import { randomInt } from 'node:crypto';

import { lockFor } from '../../common/lock.js';
import { dayToDbDate, type LocalDay } from '../../daily/day.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../prisma/client.js';
import { weekStart } from '../routines/streak.js';

import { getDuo } from './household.js';
import {
  getActiveMealPlan,
  getFoodSettings,
  syncPlanShopping,
} from './service.js';
import { foodKey } from './text.js';

type Tx = Prisma.TransactionClient;

/** Sans 0/O, 1/I/L : le code se dicte et se recopie. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_HOURS = 48;

export const normalizeCode = (code: string) =>
  code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const newCode = () =>
  Array.from(
    { length: CODE_LENGTH },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join('');

/** Toujours dans le même ordre : deux personnes qui s'invitent en même temps ne se bloquent pas. */
async function lockPeople(tx: Tx, ids: string[]) {
  for (const id of [...new Set(ids)].sort()) await lockFor(tx, 'household', id);
}

export type Invite = { code: string; expiresAt: Date };

export async function getInvite(userId: string): Promise<Invite | null> {
  const row = await prisma.household.findFirst({
    where: {
      ownerId: userId,
      memberId: null,
      codeExpiresAt: { gt: new Date() },
    },
    select: { code: true, codeExpiresAt: true },
  });
  return row?.code && row.codeExpiresAt
    ? { code: row.code, expiresAt: row.codeExpiresAt }
    : null;
}

/** Code d'invitation (le même tant qu'il est valable). Null : déjà à deux. */
export async function createInvite(userId: string): Promise<Invite | null> {
  const current = await getInvite(userId);
  if (current) return current;
  return prisma.$transaction(async (tx) => {
    await lockPeople(tx, [userId]);
    if (await getDuo(userId, tx)) return null;
    const code = newCode();
    const codeExpiresAt = new Date(Date.now() + CODE_HOURS * 3_600_000);
    await tx.household.upsert({
      where: { ownerId: userId },
      create: { ownerId: userId, code, codeExpiresAt },
      update: { code, codeExpiresAt },
    });
    return { code, expiresAt: codeExpiresAt };
  });
}

/** À qui est ce code ? Null : inconnu, expiré, ou le sien. */
export async function readInvite(userId: string, code: string) {
  const row = await prisma.household.findFirst({
    where: {
      code: normalizeCode(code),
      memberId: null,
      codeExpiresAt: { gt: new Date() },
      ownerId: { not: userId },
    },
    select: { ownerId: true, owner: { select: { name: true } } },
  });
  return row
    ? {
        ownerId: row.ownerId,
        name: row.owner.name?.trim().split(/\s+/)[0] || null,
      }
    : null;
}

export async function joinHousehold(
  userId: string,
  code: string,
  today: LocalDay,
): Promise<boolean> {
  const invite = await readInvite(userId, code);
  if (!invite) return false;
  const { ownerId } = invite;
  return prisma.$transaction(
    async (tx) => {
      await lockPeople(tx, [userId, ownerId]);
      if ((await getDuo(userId, tx)) || (await getDuo(ownerId, tx)))
        return false;
      // Ses propres invitations ne servent plus.
      await tx.household.deleteMany({ where: { ownerId: userId } });
      const { count } = await tx.household.updateMany({
        where: {
          ownerId,
          memberId: null,
          code: normalizeCode(code),
          codeExpiresAt: { gt: new Date() },
        },
        data: {
          memberId: userId,
          joinedAt: new Date(),
          code: null,
          codeExpiresAt: null,
        },
      });
      if (count !== 1) throw new Error('invite_used');
      await lockFor(tx, 'meals', ownerId);
      await bringAlong(tx, userId, ownerId, today);
      return true;
    },
    { timeout: 15_000 },
  );
}

/** À l'arrivée : ce qui restait à acheter rejoint la liste commune, et le planning s'il n'y en a pas. */
async function bringAlong(
  tx: Tx,
  userId: string,
  ownerId: string,
  today: LocalDay,
) {
  const [mine, theirs] = await Promise.all(
    [userId, ownerId].map((id) =>
      tx.shoppingListItem.findMany({ where: { userId: id } }),
    ),
  );
  const known = new Set(
    theirs.filter((i) => !i.checked).map((i) => foodKey(i.name)),
  );
  const added = mine.filter(
    (i) =>
      i.source !== 'PLAN' &&
      !i.checked &&
      !i.have &&
      !known.has(foodKey(i.name)),
  );
  if (added.length > 0)
    await tx.shoppingListItem.createMany({
      data: added.map(({ name, quantity, unit, aisle, source }) => ({
        userId: ownerId,
        name,
        quantity,
        unit,
        aisle,
        source,
      })),
    });

  // Le module s'allume chez les deux ; on cuisine désormais pour deux au moins.
  const ownerSettings = await getFoodSettings(ownerId, tx);
  const people = Math.max(2, ownerSettings.people);
  const settings = { ...ownerSettings, people };
  await tx.userModule.upsert({
    where: { userId_key: { userId: ownerId, key: 'FOOD' } },
    create: { userId: ownerId, key: 'FOOD', enabled: true, settings },
    update: { enabled: true, settings },
  });
  await tx.userModule.upsert({
    where: { userId_key: { userId, key: 'FOOD' } },
    create: { userId, key: 'FOOD', enabled: true },
    update: { enabled: true },
  });

  const week = weekStart(today);
  let plan = await getActiveMealPlan(ownerId, tx);
  if (plan?.weekStart !== week) {
    // `getActiveMealPlan` suivrait le partage : le planning de l'arrivant est lu directement.
    const own = await tx.mealPlan.findFirst({
      where: { userId, active: true, weekStart: dayToDbDate(week) },
      orderBy: { createdAt: 'desc' },
    });
    if (own) {
      await tx.mealPlan.updateMany({
        where: { userId: ownerId, active: true },
        data: { active: false },
      });
      await tx.mealPlan.create({ data: copyPlan(own, ownerId) });
      await tx.mealPlan.delete({ where: { id: own.id } });
      plan = await getActiveMealPlan(ownerId, tx);
    }
  }
  if (plan?.weekStart === week)
    await syncPlanShopping(ownerId, plan, people, tx);
}

type PlanRow = Prisma.MealPlanGetPayload<object>;

const copyPlan = (plan: PlanRow, userId: string) => ({
  userId,
  weekStart: plan.weekStart,
  meals: plan.meals as Prisma.InputJsonValue,
  instruction: plan.instruction,
  aiCallId: plan.aiCallId,
  active: plan.active,
});

/** Fin du partage : chacun repart avec les repas et la liste communs. */
export async function leaveHousehold(tx: Tx, userId: string): Promise<void> {
  await lockPeople(tx, [userId]);
  const duo = await getDuo(userId, tx);
  if (!duo) {
    await tx.household.deleteMany({ where: { ownerId: userId } });
    return;
  }
  const { ownerId, memberId } = duo;
  await lockFor(tx, 'meals', ownerId);
  const { count } = await tx.household.deleteMany({ where: { id: duo.id } });
  // L'autre vient de partir : déjà fait.
  if (count === 0) return;
  const [plans, items] = await Promise.all([
    tx.mealPlan.findMany({
      where: { userId: ownerId, createdAt: { gte: duo.joinedAt } },
    }),
    tx.shoppingListItem.findMany({ where: { userId: ownerId } }),
  ]);
  const active = await tx.mealPlan.findFirst({
    where: { userId: ownerId, active: true },
    orderBy: { createdAt: 'desc' },
  });
  if (active && !plans.some((p) => p.id === active.id)) plans.push(active);
  // L'ancienne liste de l'invité datait d'avant le partage.
  await tx.shoppingListItem.deleteMany({ where: { userId: memberId } });
  await tx.mealPlan.updateMany({
    where: { userId: memberId, active: true },
    data: { active: false },
  });
  const ids = new Map<string, string>();
  for (const plan of plans) {
    const copy = await tx.mealPlan.create({
      data: copyPlan(plan, memberId),
      select: { id: true },
    });
    ids.set(plan.id, copy.id);
  }
  if (items.length > 0)
    await tx.shoppingListItem.createMany({
      data: items.map(
        ({ name, quantity, unit, aisle, checked, have, source, planId }) => ({
          userId: memberId,
          name,
          quantity,
          unit,
          aisle,
          checked,
          have,
          source,
          planId: planId ? (ids.get(planId) ?? null) : null,
        }),
      ),
    });
}

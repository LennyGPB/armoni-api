import { z } from 'zod';

import { allowRequest } from '../../common/rate-limit.js';
import { getUserClock } from '../../daily/clock.js';
import { dayToDbDate } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import {
  currentUser,
  daySchema,
  enableModule,
  idSchema,
  INVALID,
  type ActionResult,
} from '../owner.js';

import { DATE_KINDS, WISH_KINDS } from './dates.js';
import { OUTING_MOODS, suggestOutings } from './ideas.js';
import { getCouple } from './service.js';
import {
  createInvite,
  joinHousehold,
  leaveHousehold,
  normalizeCode,
  readInvite,
} from '../food/share.js';

const MAX_DATES = 50;
const MAX_WISHES = 300;

const dateSchema = z.strictObject({
  title: z.string().trim().min(1).max(80),
  kind: z.enum(DATE_KINDS),
  date: daySchema,
  yearly: z.boolean(),
});

/** Ajoute une date importante, ou la modifie (`dateId`). */
export async function saveDateAction(
  input: unknown,
  dateId: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = dateSchema.safeParse(input);
  const id = idSchema.nullable().safeParse(dateId ?? null);
  if (!userId || !parsed.success || !id.success) return INVALID;
  const data = { ...parsed.data, date: dayToDbDate(parsed.data.date) };
  if (id.data) {
    const { count } = await prisma.importantDate.updateMany({
      where: { id: id.data, userId },
      data,
    });
    return count === 1 ? { ok: true } : INVALID;
  }
  if ((await prisma.importantDate.count({ where: { userId } })) >= MAX_DATES)
    return INVALID;
  await enableModule(userId, 'COUPLE');
  await prisma.importantDate.create({ data: { userId, ...data } });
  return { ok: true };
}

export async function deleteDateAction(dateId: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const id = idSchema.safeParse(dateId);
  if (!userId || !id.success) return INVALID;
  await prisma.importantDate.deleteMany({ where: { id: id.data, userId } });
  return { ok: true };
}

const wishSchema = z.strictObject({
  text: z.string().trim().min(1).max(160),
  detail: z.string().trim().max(400).nullable().default(null),
  kind: z.enum(WISH_KINDS),
  plannedOn: daySchema.nullable().default(null),
});

/** Note une envie (ou garde une idée), ou la modifie (`wishId`). */
export async function saveWishAction(
  input: unknown,
  wishId: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = wishSchema.safeParse(input);
  const id = idSchema.nullable().safeParse(wishId ?? null);
  if (!userId || !parsed.success || !id.success) return INVALID;
  const { plannedOn, detail, ...rest } = parsed.data;
  const data = {
    ...rest,
    detail: detail || null,
    // Un cadeau ne se planifie pas.
    plannedOn:
      plannedOn && rest.kind === 'outing' ? dayToDbDate(plannedOn) : null,
  };
  if (id.data) {
    const { count } = await prisma.coupleWish.updateMany({
      where: { id: id.data, userId },
      data,
    });
    return count === 1 ? { ok: true } : INVALID;
  }
  if ((await prisma.coupleWish.count({ where: { userId } })) >= MAX_WISHES)
    return INVALID;
  await enableModule(userId, 'COUPLE');
  await prisma.coupleWish.create({ data: { userId, ...data } });
  return { ok: true };
}

export async function setWishDoneAction(
  wishId: unknown,
  done: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = z
    .object({ id: idSchema, done: z.boolean() })
    .safeParse({ id: wishId, done });
  if (!userId || !parsed.success) return INVALID;
  await prisma.coupleWish.updateMany({
    where: {
      id: parsed.data.id,
      userId,
      doneAt: parsed.data.done ? null : { not: null },
    },
    data: { doneAt: parsed.data.done ? new Date() : null },
  });
  return { ok: true };
}

export async function deleteWishAction(wishId: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const id = idSchema.safeParse(wishId);
  if (!userId || !id.success) return INVALID;
  await prisma.coupleWish.deleteMany({ where: { id: id.data, userId } });
  return { ok: true };
}

/** Trois idées de moments à deux (IA). Rien n'est enregistré tant qu'on n'en garde pas une. */
export async function suggestOutingsAction(
  mood: unknown,
): Promise<{ title: string; detail: string }[]> {
  const userId = await currentUser();
  const parsed = z
    .enum(OUTING_MOODS)
    .nullable()
    .safeParse(mood ?? null);
  if (
    !userId ||
    !parsed.success ||
    !allowRequest(`couple-ideas:${userId}`, 6, 10 * 60_000)
  )
    return [];
  const { today } = await getUserClock(userId);
  return (
    (await suggestOutings(
      userId,
      await getCouple(userId, today),
      parsed.data,
    )) ?? []
  );
}

// ─── Courses et repas à deux ─────────────────────────────────

const codeSchema = z.string().max(40).transform(normalizeCode);

/** Dix essais par quart d'heure : un code ne se devine pas. */
const mayTryCode = (userId: string) =>
  allowRequest(`household-code:${userId}`, 10, 15 * 60_000);

export async function inviteAction(): Promise<ActionResult> {
  const userId = await currentUser();
  if (!userId) return { ok: false, error: 'unauthorized' };
  return (await createInvite(userId)) ? { ok: true } : INVALID;
}

/** Le prénom de qui invite, à confirmer avant de rejoindre. */
export async function peekInviteAction(
  code: unknown,
): Promise<{ ok: true; name: string | null } | { ok: false }> {
  const userId = await currentUser();
  const parsed = codeSchema.safeParse(code);
  if (!userId || !parsed.success || !mayTryCode(userId)) return { ok: false };
  const invite = await readInvite(userId, parsed.data);
  return invite ? { ok: true, name: invite.name } : { ok: false };
}

export async function joinAction(code: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = codeSchema.safeParse(code);
  if (!userId || !parsed.success || !mayTryCode(userId)) return INVALID;
  const { today } = await getUserClock(userId);
  return (await joinHousehold(userId, parsed.data, today))
    ? { ok: true }
    : INVALID;
}

/** Arrête le partage (ou annule l'invitation) : chacun garde une copie. */
export async function leaveAction(): Promise<ActionResult> {
  const userId = await currentUser();
  if (!userId) return { ok: false, error: 'unauthorized' };
  await prisma.$transaction((tx) => leaveHousehold(tx, userId), {
    timeout: 15_000,
  });
  return { ok: true };
}

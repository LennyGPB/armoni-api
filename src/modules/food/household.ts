import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../prisma/client.js';

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * À deux : le planning et la liste de courses vivent chez la personne qui a invité. Toute lecture
 * ou écriture de MealPlan et ShoppingListItem passe par `foodOwner`.
 */
export async function foodOwner(
  userId: string,
  db: Db = prisma,
): Promise<string> {
  const row = await db.household.findUnique({
    where: { memberId: userId },
    select: { ownerId: true },
  });
  return row?.ownerId ?? userId;
}

export type Duo = {
  id: string;
  ownerId: string;
  memberId: string;
  joinedAt: Date;
  partnerId: string;
  partnerName: string | null;
};

const firstName = (name: string | null | undefined) =>
  name?.trim().split(/\s+/)[0] || null;

/** Le partage en cours de cet utilisateur (une invitation en attente ne compte pas). */
export async function getDuo(
  userId: string,
  db: Db = prisma,
): Promise<Duo | null> {
  const row = await db.household.findFirst({
    where: {
      memberId: { not: null },
      OR: [{ ownerId: userId }, { memberId: userId }],
    },
    include: {
      owner: { select: { name: true } },
      member: { select: { name: true } },
    },
  });
  if (!row?.memberId) return null;
  const isOwner = row.ownerId === userId;
  return {
    id: row.id,
    ownerId: row.ownerId,
    memberId: row.memberId,
    joinedAt: row.joinedAt ?? row.createdAt,
    partnerId: isOwner ? row.memberId : row.ownerId,
    partnerName: firstName(isOwner ? row.member?.name : row.owner.name),
  };
}

/** Plannings visibles dans l'historique : les siens, et ceux faits à deux depuis le partage. */
export async function mealPlanScope(
  userId: string,
): Promise<Prisma.MealPlanWhereInput> {
  const duo = await getDuo(userId);
  return duo && duo.ownerId !== userId
    ? {
        OR: [
          { userId },
          { userId: duo.ownerId, createdAt: { gte: duo.joinedAt } },
        ],
      }
    : { userId };
}

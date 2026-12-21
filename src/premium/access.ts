import { Logger } from '@nestjs/common';

import { env } from '../config/env.js';
import { getDuo } from '../modules/food/household.js';
import type { ModuleKey } from '../modules/keys.js';
import { prisma } from '../prisma/client.js';
import { accessFor, readSubscriber, type Access } from './plan.js';

/**
 * Qui est abonné. RevenueCat fait foi, la table `PremiumAccess` en garde la dernière réponse.
 * Sans clé RevenueCat, rien n'est verrouillé : aucune requête ne part, la table n'est jamais lue.
 */
const logger = new Logger('premium');
const TIMEOUT_MS = 10_000;
/** Abonnement échu en base : on redemande à RevenueCat, au plus une fois par ce délai. */
const RETRY_MS = 10 * 60_000;

export const premiumOn = () => env().REVENUECAT_SECRET_KEY !== '';

/** Relit l'abonnement chez RevenueCat et l'enregistre. */
export async function syncPremium(userId: string): Promise<boolean> {
  const response = await fetch(
    `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
    {
      headers: { Authorization: `Bearer ${env().REVENUECAT_SECRET_KEY}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!response.ok) throw new Error(`revenuecat_${response.status}`);
  const body = (await response.json()) as {
    subscriber: Parameters<typeof readSubscriber>[0];
  };
  const data = { ...readSubscriber(body.subscriber), syncedAt: new Date() };
  await prisma.premiumAccess.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return data.active;
}

async function isPremium(userId: string): Promise<boolean> {
  const row = await prisma.premiumAccess.findUnique({ where: { userId } });
  if (!row?.active) return false;
  if (!row.expiresAt || row.expiresAt > new Date()) return true;
  // Échu : peut-être renouvelé sans que l'annonce soit arrivée.
  if (Date.now() - row.syncedAt.getTime() < RETRY_MS) return false;
  return syncPremium(userId).catch((error: unknown) => {
    logger.warn(`vérification impossible (${String(error)})`);
    return false;
  });
}

export async function getAccess(userId: string): Promise<Access> {
  if (!premiumOn()) return accessFor(true, false);
  if (await isPremium(userId)) return accessFor(true, false);
  const duo = await getDuo(userId);
  return accessFor(false, duo !== null && (await isPremium(duo.partnerId)));
}

/** Ne garde que les modules ouverts à cet utilisateur (les autres dorment, données intactes). */
export async function openModules<T extends { key: ModuleKey }>(
  userId: string,
  rows: T[] | Promise<T[]>,
): Promise<T[]> {
  const [list, { locked }] = await Promise.all([rows, getAccess(userId)]);
  return locked.size === 0 ? list : list.filter(({ key }) => !locked.has(key));
}

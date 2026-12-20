import { env } from '../config/env.js';
import { prisma } from '../prisma/client.js';
import { currentUserId } from '../rpc/next.js';

/**
 * Plafonds d'appels IA sur 24 h : par utilisateur et pour toute l'API (coût maîtrisé même si un
 * compte ou un bug s'emballe). Comptés en mémoire à chaque appel au modèle (réessais compris) ;
 * au premier appel d'un utilisateur, on repart des appels déjà enregistrés en base.
 */
const DAY_MS = 24 * 3600 * 1000;

type Counter = { since: number; count: number };
const users = new Map<string, Promise<Counter>>();
let everyone: Promise<Counter> | null = null;

async function seed(userId?: string): Promise<Counter> {
  const now = Date.now();
  const count = await prisma.aiCall.count({
    where: {
      ...(userId ? { userId } : {}),
      createdAt: { gte: new Date(now - DAY_MS) },
    },
  });
  return { since: now, count };
}

const expired = (counter: Counter) => Date.now() - counter.since > DAY_MS;

/** Compte un appel ; faux si un plafond est atteint. */
export async function takeAiCall(): Promise<boolean> {
  everyone ??= seed();
  let total = await everyone;
  if (expired(total)) {
    everyone = seed();
    total = await everyone;
  }
  if (total.count >= env().AI_GLOBAL_DAILY_LIMIT) return false;

  const userId = currentUserId();
  if (userId) {
    let entry = users.get(userId);
    if (!entry || expired(await entry)) {
      if (users.size > 5000) users.clear();
      entry = seed(userId);
      users.set(userId, entry);
    }
    const mine = await entry;
    if (mine.count >= env().AI_USER_DAILY_LIMIT) return false;
    mine.count += 1;
  }
  total.count += 1;
  return true;
}

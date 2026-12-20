import type { Prisma } from '../generated/prisma/client.js';

/**
 * Verrou d'une transaction, par utilisateur et par sujet : deux écritures simultanées
 * (double tap, deux appareils) passent l'une après l'autre. Libéré à la fin de la transaction.
 */
export async function lockFor(
  tx: Prisma.TransactionClient,
  subject: string,
  userId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`${subject}:${userId}`}))::text`;
}

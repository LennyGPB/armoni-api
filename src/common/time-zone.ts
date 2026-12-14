import { prisma } from '../prisma/client.js';
import { isTimeZone } from './locale.js';

/** Fuseau de l'appareil : enregistré la première fois (celui choisi dans le profil fait foi). */
export async function rememberTimeZone(
  userId: string,
  timeZone: string | undefined,
): Promise<void> {
  if (!timeZone || !isTimeZone(timeZone)) return;
  await prisma.user.updateMany({
    where: { id: userId, timeZone: null },
    data: { timeZone },
  });
}

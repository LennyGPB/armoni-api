import { dayToDbDate, shiftDay, type LocalDay } from './day.js';
import { getMoods } from '../modules/mental/service.js';
import type { ModuleKey } from '../modules/keys.js';
import { prisma } from '../prisma/client.js';

/**
 * Jour difficile : humeur basse (aujourd'hui, sinon la veille) ou mauvaise nuit. L'IA s'adoucit
 * partout (brief, cerveau, sport…). Seulement avec les modules Mental / Sommeil actifs.
 */
export async function hardDayReason(
  userId: string,
  today: LocalDay,
  modules: readonly ModuleKey[],
): Promise<'mood' | 'sleep' | null> {
  const [moods, night] = await Promise.all([
    modules.includes('MENTAL')
      ? getMoods(userId, shiftDay(today, -1), today)
      : null,
    modules.includes('SLEEP')
      ? prisma.sleepLog.findUnique({
          where: { userId_date: { userId, date: dayToDbDate(today) } },
          select: { durationMin: true, quality: true },
        })
      : null,
  ]);
  const mood = moods?.get(today) ?? moods?.get(shiftDay(today, -1)) ?? null;
  if (mood !== null && mood <= 2) return 'mood';
  if (night && (night.quality === 1 || (night.durationMin ?? 480) < 5 * 60))
    return 'sleep';
  return null;
}

import type { UserClock } from '../../daily/clock.js';
import {
  dayToDbDate,
  dbDateToDay,
  shiftDay,
  type LocalDay,
} from '../../daily/day.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../prisma/client.js';
import { moduleSettings } from '../owner.js';

import {
  dailyTimesFor,
  sleepTrends,
  usualRhythm,
  type Night,
} from './rhythm.js';

/** Nuits des `days` derniers jours, de la plus ancienne à la plus récente. */
export async function getNights(
  userId: string,
  today: LocalDay,
  days = 60,
): Promise<Night[]> {
  const from = shiftDay(today, 1 - days);
  const [logs, workouts] = await Promise.all([
    prisma.sleepLog.findMany({
      where: {
        userId,
        date: { gte: dayToDbDate(from), lte: dayToDbDate(today) },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.workout.findMany({
      where: { userId, date: { gte: dayToDbDate(shiftDay(from, -1)) } },
      select: { date: true },
    }),
  ]);
  const sport = new Set(workouts.map((w) => dbDateToDay(w.date)));
  return logs.map((log) => {
    const day = dbDateToDay(log.date);
    return {
      day,
      bedTime: log.bedTime,
      wakeTime: log.wakeTime,
      durationMin: log.durationMin,
      quality: log.quality,
      factors: log.factors,
      sport: sport.has(shiftDay(day, -1)),
    };
  });
}

/** Réglage « caler le brief et le check-in sur mon sommeil » : actif sauf refus. */
const isAligned = (settings: Record<string, unknown>) =>
  settings.align !== false;

/** Nuit notée : le brief et le check-in suivent le rythme réel (5 nuits au moins). */
export async function alignDailyTimes(userId: string, today: LocalDay) {
  const settings = await moduleSettings(userId, 'SLEEP');
  if (!isAligned(settings)) return;
  const rhythm = usualRhythm(await getNights(userId, today, 30));
  if (!rhythm) return;
  const times = dailyTimesFor(rhythm);
  await prisma.userProfile.upsert({
    where: { userId },
    create: { userId, ...times },
    update: times,
  });
}

export async function setAligned(userId: string, align: boolean) {
  const settings = await moduleSettings(userId, 'SLEEP');
  await prisma.userModule.updateMany({
    where: { userId, key: 'SLEEP' },
    data: { settings: { ...settings, align } as Prisma.InputJsonObject },
  });
}

export async function getSleep(clock: UserClock) {
  const { userId, today } = clock;
  const [nights, settings] = await Promise.all([
    getNights(userId, today),
    moduleSettings(userId, 'SLEEP'),
  ]);
  const recent = nights.filter((n) => n.day > shiftDay(today, -7));
  const durations = recent.flatMap((n) =>
    n.durationMin === null ? [] : [n.durationMin],
  );
  const disturbs = Array.isArray(settings.disturbs)
    ? settings.disturbs.filter((v): v is string => typeof v === 'string')
    : [];
  return {
    today,
    last: nights.find((n) => n.day === today) ?? null,
    nights: nights.filter((n) => n.day > shiftDay(today, -14)),
    averageMin: durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null,
    goalMin: typeof settings.hours === 'number' ? settings.hours * 60 : 8 * 60,
    disturbs,
    rhythm: usualRhythm(nights),
    nightsCount: nights.filter((n) => n.durationMin !== null).length,
    trends: sleepTrends(nights),
    align: isAligned(settings),
    briefTime: clock.briefTime,
    checkinTime: clock.checkinTime,
  };
}

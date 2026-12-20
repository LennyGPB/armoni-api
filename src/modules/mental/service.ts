import {
  dbDateToDay,
  dayBounds,
  dayToDbDate,
  localDay,
  shiftDay,
  type LocalDay,
} from '../../daily/day.js';
import type { UserClock } from '../../daily/clock.js';
import { prisma } from '../../prisma/client.js';

import {
  BUSY_LOAD,
  loadInsight,
  moodFromCheckin,
  needsSupport,
  type MentalDay,
} from './mood.js';

/** Humeur d'un jour : celle notée, sinon celle du check-in du soir. */
export async function getMoods(
  userId: string,
  from: LocalDay,
  to: LocalDay,
): Promise<Map<LocalDay, number>> {
  const range = { gte: dayToDbDate(from), lte: dayToDbDate(to) };
  const [logs, checkins] = await Promise.all([
    prisma.moodLog.findMany({
      where: { userId, date: range },
      select: { date: true, mood: true },
    }),
    prisma.checkin.findMany({
      where: { userId, date: range },
      select: { date: true, mood: true, energy: true },
    }),
  ]);
  const moods = new Map<LocalDay, number>();
  for (const c of checkins) {
    const mood = moodFromCheckin(c.mood, c.energy);
    if (mood !== null) moods.set(dbDateToDay(c.date), mood);
  }
  for (const log of logs) moods.set(dbDateToDay(log.date), log.mood);
  return moods;
}

/** Nombre de choses prévues par jour (tâches et séances faites). */
async function getLoads(clock: UserClock, from: LocalDay) {
  const { userId, timeZone, today } = clock;
  const [tasks, workouts] = await Promise.all([
    prisma.item.findMany({
      where: {
        userId,
        type: 'TASK',
        date: {
          gte: dayBounds(from, timeZone).start,
          lt: dayBounds(today, timeZone).end,
        },
      },
      select: { date: true },
    }),
    prisma.workout.findMany({
      where: { userId, date: { gte: dayToDbDate(from) } },
      select: { date: true },
    }),
  ]);
  const loads = new Map<LocalDay, number>();
  const add = (day: LocalDay) => loads.set(day, (loads.get(day) ?? 0) + 1);
  for (const task of tasks) if (task.date) add(localDay(task.date, timeZone));
  for (const workout of workouts) add(dbDateToDay(workout.date));
  return loads;
}

const HISTORY_DAYS = 42;
const SHOWN_DAYS = 14;

export async function getMental(clock: UserClock) {
  const { userId, today } = clock;
  const from = shiftDay(today, 1 - HISTORY_DAYS);
  const date = dayToDbDate(today);
  const [moods, loads, log, notes, breaths, olds] = await Promise.all([
    getMoods(userId, from, today),
    getLoads(clock, from),
    prisma.moodLog.findUnique({
      where: { userId_date: { userId, date } },
      select: { mood: true, tags: true, note: true },
    }),
    prisma.gratitude.findMany({
      where: { userId, date },
      orderBy: { createdAt: 'asc' },
      select: { id: true, text: true },
    }),
    prisma.breathSession.findMany({
      where: { userId, date: { gte: dayToDbDate(shiftDay(today, -6)) } },
      select: { date: true },
    }),
    prisma.gratitude.findMany({
      where: { userId, date: { lte: dayToDbDate(shiftDay(today, -7)) } },
      orderBy: { date: 'desc' },
      take: 60,
      select: { text: true, date: true },
    }),
  ]);
  const days: MentalDay[] = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const day = shiftDay(from, i);
    return { day, mood: moods.get(day) ?? null, load: loads.get(day) ?? 0 };
  });
  // Un bon souvenir par jour : le même toute la journée, un autre demain.
  const seed = Math.floor(Date.parse(`${today}T12:00:00Z`) / 86_400_000);
  const memory = olds.length > 0 ? olds[seed % olds.length] : null;
  const load = loads.get(today) ?? 0;
  return {
    today,
    mood: moods.get(today) ?? null,
    tags: log?.tags ?? [],
    note: log?.note ?? null,
    gratitudes: notes,
    memory: memory
      ? { text: memory.text, day: dbDateToDay(memory.date) }
      : null,
    breathedToday: breaths.some((b) => dbDateToDay(b.date) === today),
    breathsThisWeek: breaths.length,
    load,
    busy: load >= BUSY_LOAD,
    days: days.slice(-SHOWN_DAYS),
    insight: loadInsight(days),
    support: needsSupport(days),
  };
}

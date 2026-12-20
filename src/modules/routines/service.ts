import { z } from 'zod';

import type { Prisma } from '../../generated/prisma/client.js';
import {
  dayToDbDate,
  dbDateToDay,
  localDay,
  shiftDay,
  type LocalDay,
} from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';

import { suggestAdjustment, type Adjustment } from './adjust.js';
import {
  dayStatuses,
  isDueToday,
  isPaused,
  regularity,
  streakInfo,
  type DayStatus,
  type HabitHistory,
  type Pause,
  type StreakInfo,
} from './streak.js';
import type {
  HabitFrequencyKey,
  HabitMomentKey,
  HabitStatusKey,
} from './types.js';

type Tx = Prisma.TransactionClient;

const pausesSchema = z
  .array(
    z.object({
      from: z.string(),
      to: z.string().nullable(),
      trip: z.string().optional(),
    }),
  )
  .catch([]);

export function readPauses(value: unknown): Pause[] {
  return pausesSchema.parse(value);
}

/** Habitude prête à afficher (jour local de l'utilisateur). */
export type HabitView = {
  id: string;
  name: string;
  frequency: HabitFrequencyKey;
  timesPerWeek: number | null;
  weekdays: number[];
  moment: HabitMomentKey | null;
  targetMinutes: number | null;
  aspiration: string | null;
  status: HabitStatusKey;
  /** Premier jour suivi (avant, une coche ne compterait pas). */
  startDay: LocalDay;
  /** En pause pour un voyage : dernier jour de la pause (elle reprend seule ensuite). */
  pausedUntil: LocalDay | null;
  dueToday: boolean;
  doneToday: boolean;
  streak: StreakInfo;
  /** Derniers jours (du plus ancien au plus récent) : statut de chaque jour. */
  calendar: { day: LocalDay; status: DayStatus }[];
  /** Régularité sur 30 jours (0 à 1). */
  regularity: number;
  adjustment: Adjustment | null;
};

const habitSelect = {
  id: true,
  name: true,
  frequency: true,
  timesPerWeek: true,
  weekdays: true,
  moment: true,
  targetMinutes: true,
  aspiration: true,
  status: true,
  pauses: true,
  adjustDismissedAt: true,
  createdAt: true,
} as const;

type HabitRow = Prisma.HabitGetPayload<{ select: typeof habitSelect }>;

/** Historique nécessaire aux séries : depuis la création, au plus 6 mois. */
const HISTORY_DAYS = 183;

function toHistory(
  habit: HabitRow,
  checks: LocalDay[],
  timeZone: string,
): HabitHistory {
  return {
    frequency: habit.frequency,
    timesPerWeek: habit.timesPerWeek,
    weekdays: habit.weekdays,
    startDay: localDay(habit.createdAt, timeZone),
    pauses: readPauses(habit.pauses),
    checks: new Set(checks),
  };
}

function toView(
  habit: HabitRow,
  checks: LocalDay[],
  today: LocalDay,
  timeZone: string,
  calendarDays: number,
): HabitView {
  const history = toHistory(habit, checks, timeZone);
  const statuses = dayStatuses(history, today);
  const calendar: HabitView['calendar'] = [];
  for (let i = calendarDays - 1; i >= 0; i -= 1) {
    const day = shiftDay(today, -i);
    calendar.push({ day, status: statuses.get(day) ?? 'off' });
  }
  const active = habit.status === 'ACTIVE';
  return {
    id: habit.id,
    name: habit.name,
    frequency: habit.frequency,
    timesPerWeek: habit.timesPerWeek,
    weekdays: habit.weekdays,
    moment: habit.moment,
    targetMinutes: habit.targetMinutes,
    aspiration: habit.aspiration,
    status: habit.status,
    startDay: history.startDay,
    pausedUntil: active
      ? (history.pauses.find((p) => p.to !== null && isPaused(today, [p]))
          ?.to ?? null)
      : null,
    dueToday: active && isDueToday(history, today),
    doneToday: history.checks.has(today),
    streak: streakInfo(history, today),
    calendar,
    regularity: regularity(history, today, 30),
    adjustment: active
      ? suggestAdjustment(
          { ...history, targetMinutes: habit.targetMinutes },
          today,
          habit.adjustDismissedAt
            ? localDay(habit.adjustDismissedAt, timeZone)
            : null,
        )
      : null,
  };
}

/** Habitudes de l'utilisateur (archivées exclues sauf demande), avec séries et calendrier. */
export async function getHabitViews(
  userId: string,
  today: LocalDay,
  timeZone: string,
  options: {
    calendarDays?: number;
    includeArchived?: boolean;
    habitId?: string;
  } = {},
): Promise<HabitView[]> {
  const habits = await prisma.habit.findMany({
    where: {
      userId,
      ...(options.habitId ? { id: options.habitId } : {}),
      ...(options.includeArchived ? {} : { status: { not: 'ARCHIVED' } }),
    },
    orderBy: { createdAt: 'asc' },
    select: habitSelect,
  });
  if (habits.length === 0) return [];
  const checks = await prisma.habitCheck.findMany({
    where: {
      userId,
      habitId: { in: habits.map((habit) => habit.id) },
      date: { gte: dayToDbDate(shiftDay(today, -HISTORY_DAYS)) },
    },
    select: { habitId: true, date: true },
  });
  const byHabit = new Map<string, LocalDay[]>();
  for (const check of checks)
    byHabit.set(check.habitId, [
      ...(byHabit.get(check.habitId) ?? []),
      dbDateToDay(check.date),
    ]);
  return habits.map((habit) =>
    toView(
      habit,
      byHabit.get(habit.id) ?? [],
      today,
      timeZone,
      options.calendarDays ?? 28,
    ),
  );
}

// ─── Écritures (appelées par les actions, le dump et le check-in) ──

export type HabitInput = {
  name: string;
  frequency: HabitFrequencyKey;
  timesPerWeek: number | null;
  weekdays: number[];
  moment: HabitMomentKey | null;
  targetMinutes: number | null;
  aspiration: string | null;
};

export const habitInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    frequency: z.enum(['DAILY', 'WEEKLY', 'WEEKDAYS']),
    timesPerWeek: z.number().int().min(1).max(6).nullable(),
    weekdays: z.array(z.number().int().min(1).max(7)).max(7),
    moment: z.enum(['MORNING', 'AFTERNOON', 'EVENING']).nullable(),
    targetMinutes: z.number().int().min(1).max(240).nullable(),
    aspiration: z.string().trim().max(80).nullable(),
  })
  .transform((input) => ({
    ...input,
    timesPerWeek:
      input.frequency === 'WEEKLY' ? (input.timesPerWeek ?? 3) : null,
    weekdays:
      input.frequency === 'WEEKDAYS' ? [...new Set(input.weekdays)].sort() : [],
  }))
  .refine(
    (input) => input.frequency !== 'WEEKDAYS' || input.weekdays.length > 0,
    {
      path: ['weekdays'],
    },
  );

export async function createHabitRecord(
  userId: string,
  input: HabitInput,
  db: Tx | typeof prisma = prisma,
): Promise<{ id: string }> {
  // Activer le module si besoin (une habitude ajoutée par le dump ou la page Routines).
  await db.userModule.upsert({
    where: { userId_key: { userId, key: 'ROUTINES' } },
    create: { userId, key: 'ROUTINES', enabled: true },
    update: {},
  });
  return db.habit.create({ data: { userId, ...input }, select: { id: true } });
}

/** Coche une habitude un jour donné (idempotent : une coche par jour). */
export async function checkHabitOn(
  userId: string,
  habitId: string,
  day: LocalDay,
  source: 'TAP' | 'DUMP' | 'CHECKIN',
  db: Tx | typeof prisma = prisma,
): Promise<boolean> {
  const habit = await db.habit.findFirst({
    where: { id: habitId, userId },
    select: { id: true },
  });
  if (!habit) return false;
  await db.habitCheck.upsert({
    where: { habitId_date: { habitId, date: dayToDbDate(day) } },
    create: { habitId, userId, date: dayToDbDate(day), source },
    update: {},
  });
  return true;
}

/** Annule la coche d'un jour (coche faite par erreur). */
export async function uncheckHabitOn(
  userId: string,
  habitId: string,
  day: LocalDay,
) {
  await prisma.habitCheck.deleteMany({
    where: { userId, habitId, date: dayToDbDate(day) },
  });
}

/** Pause : nouvelle période ouverte ; reprise : la période se ferme la veille. */
export function nextPauses(
  pauses: Pause[],
  status: HabitStatusKey,
  today: LocalDay,
): Pause[] {
  const open = pauses.find((pause) => pause.to === null);
  if (status === 'PAUSED')
    return open ? pauses : [...pauses, { from: today, to: null }];
  const yesterday = shiftDay(today, -1);
  // Reprise le jour même de la pause : la pause n'a pas eu lieu.
  return pauses.flatMap((pause) =>
    !isPaused(today, [pause])
      ? [pause]
      : yesterday < pause.from
        ? []
        : [{ ...pause, to: yesterday }],
  );
}

/** Habitudes actives mises en pause le temps d'un voyage (elles reprennent seules au retour). */
export async function pauseForTrip(
  userId: string,
  trip: { id: string; from: LocalDay; to: LocalDay },
  db: Tx,
): Promise<void> {
  const habits = await db.habit.findMany({
    where: { userId, status: 'ACTIVE' },
    select: { id: true, pauses: true },
  });
  for (const habit of habits)
    await db.habit.update({
      where: { id: habit.id },
      data: {
        pauses: [
          ...readPauses(habit.pauses).filter((p) => p.trip !== trip.id),
          { from: trip.from, to: trip.to, trip: trip.id },
        ],
      },
    });
}

/**
 * Voyage déplacé (`dates`) ou annulé (null) : sa pause suit. Les jours déjà passés en pause le
 * restent, pour ne jamais casser une série après coup.
 */
export function moveTripPause(
  pauses: Pause[],
  trip: string,
  dates: { from: LocalDay; to: LocalDay } | null,
  today: LocalDay,
): Pause[] {
  return pauses.flatMap((pause) => {
    if (pause.trip !== trip || pause.to === null || pause.to < today)
      return [pause];
    const started = pause.from < today;
    if (dates && dates.to >= today)
      return [
        {
          ...pause,
          from: started && pause.from < dates.from ? pause.from : dates.from,
          to: dates.to,
        },
      ];
    return started ? [{ ...pause, to: shiftDay(today, -1) }] : [];
  });
}

export async function syncTripPauses(
  userId: string,
  trip: string,
  dates: { from: LocalDay; to: LocalDay } | null,
  today: LocalDay,
): Promise<void> {
  const habits = await prisma.habit.findMany({
    where: { userId },
    select: { id: true, pauses: true },
  });
  for (const habit of habits) {
    const pauses = readPauses(habit.pauses);
    if (!pauses.some((p) => p.trip === trip)) continue;
    await prisma.habit.update({
      where: { id: habit.id },
      data: { pauses: moveTripPause(pauses, trip, dates, today) },
    });
  }
}

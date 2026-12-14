import { shiftDay, type LocalDay } from '../daily/day.js';
import {
  isoWeekday,
  regularity,
  streakInfo,
  weekStart,
} from '../modules/routines/streak.js';

import type { BrainDataset } from './dataset.js';
import { normalize } from './search.js';

/**
 * Calculs du chat (logique pure, testée) : tous les chiffres d'une réponse viennent d'ici.
 */

export const PERIODS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'last_7_days',
  'last_30_days',
  'last_90_days',
  'this_year',
  'all_time',
  'custom',
] as const;
export type Period = (typeof PERIODS)[number];

export type Range = { from: LocalDay; to: LocalDay };

const monthStart = (day: LocalDay) => `${day.slice(0, 7)}-01`;
function monthEnd(day: LocalDay): LocalDay {
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${day.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}

/** Période nommée → dates (calculées par l'app, jamais par l'IA). */
export function resolvePeriod(
  period: Period,
  today: LocalDay,
  custom?: { from?: string | null; to?: string | null },
): Range {
  switch (period) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: shiftDay(today, -1), to: shiftDay(today, -1) };
    case 'this_week':
      return { from: weekStart(today), to: today };
    case 'last_week': {
      const from = shiftDay(weekStart(today), -7);
      return { from, to: shiftDay(from, 6) };
    }
    case 'this_month':
      return { from: monthStart(today), to: today };
    case 'last_month': {
      const previous = shiftDay(monthStart(today), -1);
      return { from: monthStart(previous), to: monthEnd(previous) };
    }
    case 'last_7_days':
      return { from: shiftDay(today, -6), to: today };
    case 'last_30_days':
      return { from: shiftDay(today, -29), to: today };
    case 'last_90_days':
      return { from: shiftDay(today, -89), to: today };
    case 'this_year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'all_time':
      return { from: '2000-01-01', to: today };
    case 'custom': {
      const valid = (value?: string | null) =>
        value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
      const from = valid(custom?.from) ?? shiftDay(today, -29);
      const to = valid(custom?.to) ?? today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

const within = (day: LocalDay | null, range: Range) =>
  day !== null && day >= range.from && day <= range.to;

// ─── Budget ─────────────────────────────────────────────────

export function expenseTotals(
  ds: BrainDataset,
  range: Range,
  category?: string | null,
) {
  const lines = ds.expenses.filter(
    (e) => within(e.day, range) && (!category || e.category === category),
  );
  const byCategory = new Map<string, number>();
  for (const e of lines)
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);
  return {
    total: lines.reduce((sum, e) => sum + e.amount, 0),
    count: lines.length,
    byCategory: [...byCategory]
      .map(([key, total]) => ({ category: key, total }))
      .sort((a, b) => b.total - a.total),
    largest: [...lines].sort((a, b) => b.amount - a.amount).slice(0, 5),
  };
}

export function envelopeStatus(ds: BrainDataset) {
  return ds.envelopes.map((envelope) => {
    const range: Range =
      envelope.period === 'WEEK'
        ? { from: weekStart(ds.today), to: ds.today }
        : { from: monthStart(ds.today), to: ds.today };
    const spent = expenseTotals(ds, range, envelope.category).total;
    return {
      period: envelope.period,
      category: envelope.category,
      amount: envelope.amount,
      spent,
      left: envelope.amount - spent,
      percent:
        envelope.amount > 0 ? Math.round((spent / envelope.amount) * 100) : 0,
    };
  });
}

// ─── Activités ──────────────────────────────────────────────

export const ACTIVITY_KINDS = [
  'workouts',
  'reading_sessions',
  'habit_checks',
  'meals_cooked',
  'tasks_done',
  'checkins',
  'books_finished',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

type Entry = { id: string; day: LocalDay; title: string };

function entries(
  ds: BrainDataset,
  kind: ActivityKind,
  habit?: string | null,
): Entry[] {
  switch (kind) {
    case 'workouts':
      return ds.workouts.map((w) => ({ id: w.id, day: w.day, title: w.title }));
    case 'reading_sessions':
      return ds.readings.map((r) => ({ id: r.id, day: r.day, title: r.book }));
    case 'habit_checks':
      return matchHabits(ds, habit).flatMap((h) =>
        h.checks.map((day) => ({ id: `${h.id}:${day}`, day, title: h.name })),
      );
    case 'meals_cooked':
      return ds.meals
        .filter((m) => m.status === 'COOKED')
        .map((m) => ({ id: m.id, day: m.day, title: m.title }));
    case 'tasks_done':
      return ds.tasks.flatMap((t) =>
        t.status === 'DONE' && t.doneDay
          ? [{ id: t.id, day: t.doneDay, title: t.title }]
          : [],
      );
    case 'checkins':
      return ds.checkins.map((c) => ({ id: c.id, day: c.day, title: c.mood }));
    case 'books_finished':
      return ds.books.flatMap((b) =>
        b.finishedDay ? [{ id: b.id, day: b.finishedDay, title: b.title }] : [],
      );
  }
}

export function activityCount(
  ds: BrainDataset,
  kind: ActivityKind,
  range: Range,
  habit?: string | null,
) {
  const list = entries(ds, kind, habit)
    .filter((e) => within(e.day, range))
    .sort((a, b) => b.day.localeCompare(a.day));
  return {
    count: list.length,
    days: new Set(list.map((e) => e.day)).size,
    items: list.slice(0, 10),
  };
}

// ─── Habitudes ──────────────────────────────────────────────

export function matchHabits(ds: BrainDataset, name?: string | null) {
  if (!name) return ds.habits;
  const wanted = normalize(name);
  const root = wanted.slice(0, Math.max(4, wanted.length - 3));
  return ds.habits.filter((h) => {
    const value = normalize(h.name);
    return (
      value.includes(wanted) || wanted.includes(value) || value.includes(root)
    );
  });
}

export function habitStatus(ds: BrainDataset, name?: string | null) {
  return matchHabits(ds, name).map((h) => {
    const history = {
      frequency: h.frequency,
      timesPerWeek: h.timesPerWeek,
      weekdays: h.weekdays,
      startDay: h.startDay,
      pauses: h.pauses,
      checks: new Set(h.checks),
    };
    const streak = streakInfo(history, ds.today);
    return {
      id: h.id,
      name: h.name,
      status: h.status,
      streakCurrent: streak.current,
      streakBest: streak.best,
      streakUnit: streak.unit,
      jokersLeft: streak.jokersLeft,
      regularity30DaysPercent: Math.round(
        regularity(history, ds.today, 30) * 100,
      ),
      doneToday: h.checks.includes(ds.today),
      checksLast30Days: h.checks.filter((day) => day > shiftDay(ds.today, -30))
        .length,
    };
  });
}

// ─── Journée, lecture, voyages ──────────────────────────────

export function dayPlan(ds: BrainDataset, day: LocalDay) {
  const weekday = isoWeekday(day);
  return {
    day,
    tasks: ds.tasks
      .filter((t) => t.day === day && t.status !== 'SKIPPED')
      .map((t) => ({
        id: t.id,
        title: t.title,
        time: t.time,
        done: t.status === 'DONE',
      })),
    overdueTasks:
      day === ds.today
        ? ds.tasks
            .filter((t) => t.status === 'TODO' && t.day !== null && t.day < day)
            .map((t) => ({ id: t.id, title: t.title, day: t.day }))
        : [],
    habits: ds.habits
      .filter(
        (h) =>
          h.status === 'ACTIVE' &&
          (h.frequency !== 'WEEKDAYS' || h.weekdays.includes(weekday)),
      )
      .map((h) => ({
        id: h.id,
        name: h.name,
        moment: h.moment,
        minutes: h.targetMinutes,
        done: h.checks.includes(day),
      })),
    plannedWorkout:
      ds.plannedSessions.find((s) => s.weekday === weekday) ?? null,
    workoutsDone: ds.workouts
      .filter((w) => w.day === day)
      .map((w) => ({ id: w.id, title: w.title })),
    meals: ds.meals
      .filter((m) => m.day === day)
      .map((m) => ({
        id: m.id,
        slot: m.slot,
        title: m.title,
        minutes: m.minutes,
        status: m.status,
      })),
    currentBooks: ds.books
      .filter((b) => b.status === 'READING')
      .map((b) => ({
        id: b.id,
        title: b.title,
        progressPercent: b.progressPercent,
      })),
    ongoingTrip:
      ds.trips.find(
        (t) =>
          t.startDay !== null &&
          t.endDay !== null &&
          t.startDay <= day &&
          t.endDay >= day,
      ) ?? null,
  };
}

export function readingStatus(ds: BrainDataset) {
  return {
    current: ds.books.filter((b) => b.status === 'READING'),
    toRead: ds.books.filter((b) => b.status === 'TO_READ').slice(0, 8),
    recentlyFinished: ds.books
      .filter((b) => b.finishedDay)
      .sort((a, b) => (b.finishedDay ?? '').localeCompare(a.finishedDay ?? ''))
      .slice(0, 5),
    recommendations: ds.recommendations.slice(0, 5),
  };
}

export function tripsStatus(ds: BrainDataset) {
  return {
    ongoing: ds.trips.filter(
      (t) =>
        t.startDay &&
        t.endDay &&
        t.startDay <= ds.today &&
        t.endDay >= ds.today,
    ),
    upcoming: ds.trips
      .filter((t) => t.startDay && t.startDay > ds.today)
      .sort((a, b) => (a.startDay ?? '').localeCompare(b.startDay ?? '')),
    past: ds.trips.filter((t) => t.endDay && t.endDay < ds.today),
    ideas: ds.trips.filter((t) => t.status === 'IDEA'),
  };
}

// ─── Tendances (seulement avec assez de données) ────────────

export const MIN_PATTERN_SAMPLES = 8;
export const MIN_CORRELATION_DAYS = 5;

const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

function moment(hour: number): 'morning' | 'afternoon' | 'evening' | 'night' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'night';
}

/** Quand l'utilisateur fait une activité : par jour de la semaine (et moment, pour la lecture). */
export function patterns(ds: BrainDataset, kind: ActivityKind, range: Range) {
  const list = entries(ds, kind).filter((e) => within(e.day, range));
  const byWeekday = Object.fromEntries(
    WEEKDAYS.map((name) => [name, 0]),
  ) as Record<(typeof WEEKDAYS)[number], number>;
  for (const e of list) byWeekday[WEEKDAYS[isoWeekday(e.day) - 1]] += 1;
  const byMoment: Record<string, number> = {};
  if (kind === 'reading_sessions')
    for (const r of ds.readings)
      if (within(r.day, range) && r.hour !== null)
        byMoment[moment(r.hour)] = (byMoment[moment(r.hour)] ?? 0) + 1;
  return {
    samples: list.length,
    enoughData: list.length >= MIN_PATTERN_SAMPLES,
    byWeekday,
    byMoment,
  };
}

export const CORRELATION_FACTORS = [
  'workout',
  'reading',
  'habit',
  'meal_cooked',
] as const;
export const CORRELATION_OUTCOMES = ['energy', 'good_mood', 'sleep'] as const;

const GOOD_MOODS = [
  'productive',
  'calm',
  'happy',
  'great',
  'good',
  'serene',
  'proud',
  'motivated',
  'focused',
];

/**
 * Énergie (ou humeur) du check-in les jours avec / sans l'activité, et le lendemain.
 * Le sommeil n'est pas suivi : `available: false`.
 */
export function correlate(
  ds: BrainDataset,
  factor: (typeof CORRELATION_FACTORS)[number],
  outcome: (typeof CORRELATION_OUTCOMES)[number],
  range: Range,
  habit?: string | null,
) {
  if (outcome === 'sleep')
    return { available: false as const, reason: 'sleep_not_tracked' };
  const factorDays = new Set(
    (factor === 'workout'
      ? ds.workouts.map((w) => w.day)
      : factor === 'reading'
        ? ds.readings.map((r) => r.day)
        : factor === 'meal_cooked'
          ? ds.meals.filter((m) => m.status === 'COOKED').map((m) => m.day)
          : matchHabits(ds, habit).flatMap((h) => h.checks)
    ).filter((day) => within(day, range)),
  );
  const value = (c: BrainDataset['checkins'][number]) =>
    outcome === 'energy' ? c.energy : GOOD_MOODS.includes(c.mood) ? 1 : 0;
  const withDays: number[] = [];
  const withoutDays: number[] = [];
  const nextDayAfter: number[] = [];
  const nextDayOther: number[] = [];
  for (const c of ds.checkins) {
    if (!within(c.day, range)) continue;
    const v = value(c);
    if (v === null) continue;
    (factorDays.has(c.day) ? withDays : withoutDays).push(v);
    (factorDays.has(shiftDay(c.day, -1)) ? nextDayAfter : nextDayOther).push(v);
  }
  const avg = (list: number[]) =>
    list.length
      ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10
      : null;
  const scale =
    outcome === 'energy' ? '1_to_5' : 'share_of_good_mood_days_0_to_1';
  return {
    available: true as const,
    scale,
    sameDay: {
      withActivity: avg(withDays),
      withoutActivity: avg(withoutDays),
      samplesWith: withDays.length,
      samplesWithout: withoutDays.length,
    },
    nextDay: {
      afterActivity: avg(nextDayAfter),
      otherDays: avg(nextDayOther),
      samplesAfter: nextDayAfter.length,
      samplesOther: nextDayOther.length,
    },
    enoughData:
      withDays.length >= MIN_CORRELATION_DAYS &&
      withoutDays.length >= MIN_CORRELATION_DAYS,
  };
}

import { z } from 'zod';

import { correlate, expenseTotals, patterns } from '../brain/compute.js';
import type { BrainDataset } from '../brain/dataset.js';
import { shiftDay, type LocalDay } from '../daily/day.js';
import {
  suggestAdjustment,
  type Adjustment,
} from '../modules/routines/adjust.js';
import {
  isoWeekday,
  weekStart as mondayOf,
} from '../modules/routines/streak.js';

/**
 * Revue de la semaine (logique pure, testée) : tous les chiffres viennent d'ici. L'IA ne fait
 * que formuler « ta semaine en bref » et proposer des intentions mesurables.
 */

// ─── Disponibilité ──────────────────────────────────────────

/**
 * Semaine à passer en revue : le dimanche dès l'heure du check-in (la semaine en cours),
 * puis tout le lundi (la semaine qui vient de finir). Sinon `null`.
 */
export function reviewWeekStart(
  today: LocalDay,
  nowTime: string,
  checkinTime: string,
): LocalDay | null {
  const weekday = isoWeekday(today);
  if (weekday === 7) return nowTime >= checkinTime ? mondayOf(today) : null;
  if (weekday === 1) return shiftDay(today, -7);
  return null;
}

// ─── Faits ──────────────────────────────────────────────────

export const FIGURE_KEYS = [
  'spent',
  'workouts',
  'workoutMinutes',
  'readingDays',
  'pages',
  'habitRate',
  'mealsCooked',
  'tasksDone',
  'checkins',
] as const;
export type FigureKey = (typeof FIGURE_KEYS)[number];

export type Figure = {
  key: FigureKey;
  current: number;
  previous: number;
  /** money : centimes ; percent : 0-100. */
  unit: 'money' | 'count' | 'minutes' | 'percent';
};

export type LingeringTask = {
  id: string;
  title: string;
  day: LocalDay;
  overdueDays: number;
  postponed: number;
};

export type WeakHabit = {
  id: string;
  name: string;
  regularityPercent: number;
  adjustment: Adjustment;
};

export type Observation =
  | {
      kind: 'readingMoment';
      moment: 'morning' | 'afternoon' | 'evening' | 'night';
      percent: number;
      samples: number;
    }
  | {
      kind: 'energyWorkout';
      withWorkout: number;
      withoutWorkout: number;
      samples: number;
    }
  | { kind: 'weekendSpending'; percent: number; samples: number };

export type ReviewProgress = {
  xpWeek: number;
  level: number;
  streakDays: number;
  questsDone: { title: string; xp: number }[];
  questsFailed: { title: string }[];
  badges: string[];
};

export type NextWeek = {
  tasks: { title: string; day: LocalDay }[];
  plannedSessions: number;
  trips: { title: string; startDay: LocalDay }[];
  mealPlanReady: boolean | null;
  envelope: number | null;
};

export type ReviewFacts = {
  weekStart: LocalDay;
  weekEnd: LocalDay;
  currency: string;
  locale: 'fr' | 'en';
  figures: Figure[];
  highlights: {
    bestHabit: { name: string; checks: number } | null;
    topCategory: { category: string; amount: number } | null;
    booksFinished: string[];
  };
  progress: ReviewProgress | null;
  lingering: { tasks: LingeringTask[]; habits: WeakHabit[] };
  observations: Observation[];
  nextWeek: NextWeek;
};

/** Tâche en retard depuis plus de 7 jours, ou reportée au moins 2 fois. */
export const OVERDUE_DAYS = 7;
export const POSTPONED_TIMES = 2;
/** Observations : sur 4 semaines, seulement avec assez d'éléments. */
export const OBSERVATION_DAYS = 28;
export const MIN_OBSERVATION_SAMPLES = 8;

const within = (day: LocalDay | null, from: LocalDay, to: LocalDay) =>
  day !== null && day >= from && day <= to;

function habitRate(
  ds: BrainDataset,
  from: LocalDay,
  to: LocalDay,
): number | null {
  const rates: number[] = [];
  for (const h of ds.habits) {
    if (h.status !== 'ACTIVE' || h.startDay > to) continue;
    const expected =
      h.frequency === 'DAILY'
        ? 7
        : h.frequency === 'WEEKDAYS'
          ? h.weekdays.length
          : Math.max(1, h.timesPerWeek ?? 1);
    if (expected === 0) continue;
    const checks = h.checks.filter((day) => within(day, from, to)).length;
    rates.push(Math.min(1, checks / expected));
  }
  if (rates.length === 0) return null;
  return Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 100);
}

function weekFigures(ds: BrainDataset, from: LocalDay, to: LocalDay) {
  const has = (key: BrainDataset['modules'][number]) =>
    ds.modules.includes(key);
  const workouts = ds.workouts.filter((w) => within(w.day, from, to));
  const readings = ds.readings.filter((r) => within(r.day, from, to));
  const values: Partial<Record<FigureKey, number>> = {
    tasksDone: ds.tasks.filter(
      (t) => t.status === 'DONE' && within(t.doneDay, from, to),
    ).length,
    checkins: ds.checkins.filter((c) => within(c.day, from, to)).length,
  };
  if (has('BUDGET'))
    values.spent = Math.max(0, expenseTotals(ds, { from, to }).total);
  if (has('SPORT')) {
    values.workouts = workouts.length;
    values.workoutMinutes = workouts.reduce(
      (sum, w) => sum + (w.durationMin ?? 0),
      0,
    );
  }
  if (has('READING')) {
    values.readingDays = new Set(readings.map((r) => r.day)).size;
    values.pages = readings.reduce((sum, r) => sum + (r.pages ?? 0), 0);
  }
  if (has('ROUTINES')) {
    const rate = habitRate(ds, from, to);
    if (rate !== null) values.habitRate = rate;
  }
  if (has('FOOD'))
    values.mealsCooked = ds.meals.filter(
      (m) => m.status === 'COOKED' && within(m.day, from, to),
    ).length;
  return values;
}

const UNITS: Record<FigureKey, Figure['unit']> = {
  spent: 'money',
  workouts: 'count',
  workoutMinutes: 'minutes',
  readingDays: 'count',
  pages: 'count',
  habitRate: 'percent',
  mealsCooked: 'count',
  tasksDone: 'count',
  checkins: 'count',
};

function observations(ds: BrainDataset, end: LocalDay): Observation[] {
  const range = { from: shiftDay(end, -(OBSERVATION_DAYS - 1)), to: end };
  const list: Observation[] = [];

  if (ds.modules.includes('SPORT')) {
    const energy = correlate(ds, 'workout', 'energy', range);
    if (energy.available && energy.enoughData) {
      const { withActivity, withoutActivity, samplesWith, samplesWithout } =
        energy.sameDay;
      if (
        withActivity !== null &&
        withoutActivity !== null &&
        Math.abs(withActivity - withoutActivity) >= 0.8
      )
        list.push({
          kind: 'energyWorkout',
          withWorkout: withActivity,
          withoutWorkout: withoutActivity,
          samples: samplesWith + samplesWithout,
        });
    }
  }

  if (ds.modules.includes('READING')) {
    const reading = patterns(ds, 'reading_sessions', range);
    const total = Object.values(reading.byMoment).reduce((a, b) => a + b, 0);
    const [moment, count] =
      Object.entries(reading.byMoment).sort((a, b) => b[1] - a[1])[0] ?? [];
    if (total >= MIN_OBSERVATION_SAMPLES && moment && count / total >= 0.6)
      list.push({
        kind: 'readingMoment',
        moment: moment as Extract<
          Observation,
          { kind: 'readingMoment' }
        >['moment'],
        percent: Math.round((count / total) * 100),
        samples: total,
      });
  }

  if (ds.modules.includes('BUDGET')) {
    const lines = ds.expenses.filter(
      (e) => e.amount > 0 && within(e.day, range.from, range.to),
    );
    const total = lines.reduce((sum, e) => sum + e.amount, 0);
    const weekend = lines
      .filter((e) => isoWeekday(e.day) >= 6)
      .reduce((sum, e) => sum + e.amount, 0);
    // 2 jours sur 7 : on ne le relève qu'au-delà de 60 % des dépenses.
    if (
      lines.length >= MIN_OBSERVATION_SAMPLES &&
      total > 0 &&
      weekend / total >= 0.6
    )
      list.push({
        kind: 'weekendSpending',
        percent: Math.round((weekend / total) * 100),
        samples: lines.length,
      });
  }
  return list.slice(0, 2);
}

/** Les faits de la revue : la semaine, la précédente, ce qui traîne et la suivante. */
export function computeReviewFacts(input: {
  ds: BrainDataset;
  weekStart: LocalDay;
  /** Nombre de reports par tâche (réponses des check-ins). */
  postponed: ReadonlyMap<string, number>;
  progress: ReviewProgress | null;
  nextWeek: Pick<NextWeek, 'mealPlanReady' | 'envelope'>;
}): ReviewFacts {
  const { ds, weekStart } = input;
  const weekEnd = shiftDay(weekStart, 6);
  const previousStart = shiftDay(weekStart, -7);
  const current = weekFigures(ds, weekStart, weekEnd);
  const previous = weekFigures(ds, previousStart, shiftDay(weekStart, -1));

  const figures: Figure[] = FIGURE_KEYS.flatMap((key) =>
    current[key] === undefined
      ? []
      : [
          {
            key,
            current: current[key],
            previous: previous[key] ?? 0,
            unit: UNITS[key],
          },
        ],
  );

  const bestHabit =
    ds.habits
      .filter((h) => h.status === 'ACTIVE')
      .map((h) => ({
        name: h.name,
        checks: h.checks.filter((d) => within(d, weekStart, weekEnd)).length,
      }))
      .filter((h) => h.checks > 0)
      .sort((a, b) => b.checks - a.checks)[0] ?? null;
  const top = ds.modules.includes('BUDGET')
    ? expenseTotals(ds, { from: weekStart, to: weekEnd }).byCategory.find(
        (c) => c.total > 0,
      )
    : undefined;

  // Ce qui traîne, vu depuis aujourd'hui (la revue se fait le dimanche soir ou le lundi).
  const reference = ds.today;
  const tasks: LingeringTask[] = ds.tasks
    .filter((t) => t.status === 'TODO' && t.day !== null && t.day < reference)
    .map((t) => ({
      id: t.id,
      title: t.title,
      day: t.day!,
      overdueDays: Math.round(
        (Date.parse(reference) - Date.parse(t.day!)) / 86_400_000,
      ),
      postponed: input.postponed.get(t.id) ?? 0,
    }))
    .filter(
      (t) => t.overdueDays > OVERDUE_DAYS || t.postponed >= POSTPONED_TIMES,
    )
    .sort((a, b) => b.postponed - a.postponed || b.overdueDays - a.overdueDays)
    .slice(0, 6);

  const habits: WeakHabit[] = ds.modules.includes('ROUTINES')
    ? ds.habits.flatMap((h) => {
        if (h.status !== 'ACTIVE') return [];
        const history = {
          frequency: h.frequency,
          timesPerWeek: h.timesPerWeek,
          weekdays: h.weekdays,
          startDay: h.startDay,
          pauses: h.pauses,
          checks: new Set(h.checks),
          targetMinutes: h.targetMinutes,
        };
        const adjustment = suggestAdjustment(
          history,
          reference,
          h.adjustDismissedDay ?? null,
        );
        if (!adjustment) return [];
        const recent = h.checks.filter(
          (d) => d > shiftDay(reference, -21),
        ).length;
        const expected =
          (h.frequency === 'DAILY'
            ? 7
            : h.frequency === 'WEEKDAYS'
              ? h.weekdays.length
              : Math.max(1, h.timesPerWeek ?? 1)) * 3;
        return [
          {
            id: h.id,
            name: h.name,
            regularityPercent: Math.min(
              100,
              Math.round((recent / Math.max(1, expected)) * 100),
            ),
            adjustment,
          },
        ];
      })
    : [];

  const nextStart = shiftDay(weekStart, 7);
  const nextEnd = shiftDay(nextStart, 6);
  return {
    weekStart,
    weekEnd,
    currency: ds.currency,
    locale: ds.locale,
    figures,
    highlights: {
      bestHabit,
      topCategory: top ? { category: top.category, amount: top.total } : null,
      booksFinished: ds.books
        .filter((b) => within(b.finishedDay, weekStart, weekEnd))
        .map((b) => b.title),
    },
    progress: input.progress,
    lingering: { tasks, habits },
    observations: observations(ds, weekEnd < ds.today ? weekEnd : ds.today),
    nextWeek: {
      tasks: ds.tasks
        .filter((t) => t.status === 'TODO' && within(t.day, nextStart, nextEnd))
        .sort((a, b) => (a.day ?? '').localeCompare(b.day ?? ''))
        .slice(0, 8)
        .map((t) => ({ title: t.title, day: t.day! })),
      plannedSessions: ds.modules.includes('SPORT')
        ? ds.plannedSessions.length
        : 0,
      trips: ds.trips
        .filter((t) => within(t.startDay, nextStart, nextEnd))
        .map((t) => ({ title: t.title, startDay: t.startDay! })),
      mealPlanReady: ds.modules.includes('FOOD')
        ? input.nextWeek.mealPlanReady
        : null,
      envelope: ds.modules.includes('BUDGET') ? input.nextWeek.envelope : null,
    },
  };
}

// ─── Validation du JSON stocké ──────────────────────────────

const localDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const reviewFactsSchema: z.ZodType<ReviewFacts> = z.object({
  weekStart: localDay,
  weekEnd: localDay,
  currency: z.string(),
  locale: z.enum(['fr', 'en']),
  figures: z.array(
    z.object({
      key: z.enum(FIGURE_KEYS),
      current: z.number(),
      previous: z.number(),
      unit: z.enum(['money', 'count', 'minutes', 'percent']),
    }),
  ),
  highlights: z.object({
    bestHabit: z.object({ name: z.string(), checks: z.number() }).nullable(),
    topCategory: z
      .object({ category: z.string(), amount: z.number() })
      .nullable(),
    booksFinished: z.array(z.string()),
  }),
  progress: z
    .object({
      xpWeek: z.number(),
      level: z.number(),
      streakDays: z.number(),
      questsDone: z.array(z.object({ title: z.string(), xp: z.number() })),
      questsFailed: z.array(z.object({ title: z.string() })),
      badges: z.array(z.string()),
    })
    .nullable(),
  lingering: z.object({
    tasks: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        day: localDay,
        overdueDays: z.number(),
        postponed: z.number(),
      }),
    ),
    habits: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        regularityPercent: z.number(),
        adjustment: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('frequency'), timesPerWeek: z.number() }),
          z.object({ kind: z.literal('duration'), minutes: z.number() }),
          z.object({ kind: z.literal('pause') }),
        ]),
      }),
    ),
  }),
  observations: z.array(
    z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('readingMoment'),
        moment: z.enum(['morning', 'afternoon', 'evening', 'night']),
        percent: z.number(),
        samples: z.number(),
      }),
      z.object({
        kind: z.literal('energyWorkout'),
        withWorkout: z.number(),
        withoutWorkout: z.number(),
        samples: z.number(),
      }),
      z.object({
        kind: z.literal('weekendSpending'),
        percent: z.number(),
        samples: z.number(),
      }),
    ]),
  ),
  nextWeek: z.object({
    tasks: z.array(z.object({ title: z.string(), day: localDay })),
    plannedSessions: z.number(),
    trips: z.array(z.object({ title: z.string(), startDay: localDay })),
    mealPlanReady: z.boolean().nullable(),
    envelope: z.number().nullable(),
  }),
});

// ─── Ce que voit l'IA ───────────────────────────────────────

const money = (minor: number) => (minor / 100).toFixed(2);

/**
 * Faits envoyés au modèle pour « ta semaine en bref » : montants en unités (« 41.50 »),
 * sans identifiants. Sert aussi de référence pour vérifier les nombres du texte.
 */
export function modelFacts(facts: ReviewFacts) {
  return {
    week: { from: facts.weekStart, to: facts.weekEnd },
    currency: facts.currency,
    figures: facts.figures.map((f) => ({
      key: f.key,
      thisWeek: f.unit === 'money' ? money(f.current) : f.current,
      previousWeek: f.unit === 'money' ? money(f.previous) : f.previous,
      unit: f.unit === 'money' ? facts.currency : f.unit,
    })),
    highlights: {
      bestHabit: facts.highlights.bestHabit,
      topSpendingCategory: facts.highlights.topCategory
        ? {
            category: facts.highlights.topCategory.category,
            amount: money(facts.highlights.topCategory.amount),
          }
        : null,
      booksFinished: facts.highlights.booksFinished,
    },
    progress: facts.progress && {
      xpThisWeek: facts.progress.xpWeek,
      level: facts.progress.level,
      streakDays: facts.progress.streakDays,
      questsDone: facts.progress.questsDone.map((q) => q.title).filter(Boolean),
      questsDoneCount: facts.progress.questsDone.length,
      questsMissedCount: facts.progress.questsFailed.length,
      badgesEarnedCount: facts.progress.badges.length,
    },
    lingeringTasksCount: facts.lingering.tasks.length,
  };
}

import { shiftDay, type LocalDay } from '../daily/day.js';
import type { ModuleKey } from '../modules/keys.js';

import type { XpFact } from './ledger.js';
import type { XpSourceKey } from './rules.js';

/**
 * Quêtes de la semaine (logique pure, testée). Chaque quête est une mesure sur les données
 * (jamais déclarative) : l'IA choisit les mesures et écrit le titre, l'app fixe et vérifie
 * l'objectif (réaliste au vu des 4 dernières semaines) et la récompense.
 */

export const QUEST_METRICS = [
  'READING_DAYS',
  'WORKOUTS',
  'HABIT_CHECKS',
  'MEALS_COOKED',
  'TASKS_DONE',
  'CHECKINS',
  'ACTIVE_DAYS',
  'NO_SPEND_WEEKEND',
  'CALM_DAYS',
  'NIGHTS',
] as const;
export type QuestMetric = (typeof QUEST_METRICS)[number];

export function isQuestMetric(value: string): value is QuestMetric {
  return (QUEST_METRICS as readonly string[]).includes(value);
}

type MetricDef = {
  /** Module requis (null : toujours disponible). */
  module: ModuleKey | null;
  /** Source d'XP comptée (null : mesure particulière). */
  source: XpSourceKey | null;
  /** Compte les jours distincts plutôt que les actions. */
  distinctDays?: boolean;
  /** Objectif pour un débutant (aucun historique). */
  starter: number;
  max: number;
  /** XP par unité d'objectif. */
  perUnit: number;
};

export const METRICS: Record<QuestMetric, MetricDef> = {
  READING_DAYS: {
    module: 'READING',
    source: 'READING',
    distinctDays: true,
    starter: 2,
    max: 7,
    perUnit: 15,
  },
  WORKOUTS: {
    module: 'SPORT',
    source: 'WORKOUT',
    starter: 2,
    max: 6,
    perUnit: 20,
  },
  HABIT_CHECKS: {
    module: 'ROUTINES',
    source: 'HABIT',
    starter: 5,
    max: 40,
    perUnit: 4,
  },
  MEALS_COOKED: {
    module: 'FOOD',
    source: 'MEAL_COOKED',
    starter: 2,
    max: 7,
    perUnit: 12,
  },
  TASKS_DONE: {
    module: null,
    source: 'TASK_DONE',
    starter: 3,
    max: 25,
    perUnit: 5,
  },
  CHECKINS: {
    module: null,
    source: 'CHECKIN',
    distinctDays: true,
    starter: 3,
    max: 7,
    perUnit: 10,
  },
  ACTIVE_DAYS: { module: null, source: null, starter: 4, max: 7, perUnit: 10 },
  NO_SPEND_WEEKEND: {
    module: 'BUDGET',
    source: null,
    starter: 1,
    max: 1,
    perUnit: 60,
  },
  CALM_DAYS: {
    module: 'MENTAL',
    source: 'MENTAL',
    distinctDays: true,
    starter: 3,
    max: 7,
    perUnit: 10,
  },
  NIGHTS: {
    module: 'SLEEP',
    source: 'SLEEP',
    distinctDays: true,
    starter: 4,
    max: 7,
    perUnit: 10,
  },
};

/** Mesures disponibles avec les modules actifs. */
export function availableMetrics(modules: readonly ModuleKey[]): QuestMetric[] {
  return QUEST_METRICS.filter((metric) => {
    const required = METRICS[metric].module;
    return required === null || modules.includes(required);
  });
}

export type WeekData = {
  facts: XpFact[];
  /** Jours actifs (toutes actions). */
  activeDays: ReadonlySet<LocalDay>;
  /** Dépenses (jour, catégorie) pour les quêtes « zéro dépense ». */
  expenses: { day: LocalDay; category: string }[];
};

const inWeek = (day: LocalDay, start: LocalDay) =>
  day >= start && day <= shiftDay(start, 6);

/** Valeur brute d'une mesure sur une semaine. */
export function metricValue(
  metric: QuestMetric,
  weekStart: LocalDay,
  data: WeekData,
  scope: { category?: string | null } = {},
): number {
  const def = METRICS[metric];
  if (metric === 'ACTIVE_DAYS')
    return [...data.activeDays].filter((day) => inWeek(day, weekStart)).length;
  if (metric === 'NO_SPEND_WEEKEND') {
    const weekend = [shiftDay(weekStart, 5), shiftDay(weekStart, 6)];
    return data.expenses.filter(
      (e) =>
        weekend.includes(e.day) &&
        (!scope.category || e.category === scope.category),
    ).length;
  }
  const facts = data.facts.filter(
    (f) => f.source === def.source && inWeek(f.day, weekStart),
  );
  return def.distinctDays
    ? new Set(facts.map((f) => f.day)).size
    : facts.length;
}

export type QuestState = {
  value: number;
  target: number;
  done: boolean;
  /** Ne peut plus être réussie (dépense ce week-end, semaine finie). */
  failed: boolean;
};

export function questState(
  quest: {
    metric: QuestMetric;
    target: number;
    scope?: { category?: string | null };
  },
  weekStart: LocalDay,
  today: LocalDay,
  data: WeekData,
): QuestState {
  const value = metricValue(quest.metric, weekStart, data, quest.scope);
  const weekOver = today > shiftDay(weekStart, 6);
  if (quest.metric === 'NO_SPEND_WEEKEND') {
    // Réussie quand le week-end est passé sans dépense ; ratée dès la première.
    const done = value === 0 && weekOver;
    return { value: done ? 1 : 0, target: 1, done, failed: value > 0 };
  }
  const done = value >= quest.target;
  return {
    value: Math.min(value, quest.target),
    target: quest.target,
    done,
    failed: !done && weekOver,
  };
}

/** Moyenne par semaine sur les 4 semaines complètes avant `weekStart`. */
export function baseline(
  metric: QuestMetric,
  weekStart: LocalDay,
  data: WeekData,
): number {
  if (metric === 'NO_SPEND_WEEKEND') return 0;
  let total = 0;
  for (let i = 1; i <= 4; i += 1)
    total += metricValue(metric, shiftDay(weekStart, -7 * i), data);
  return total / 4;
}

/** Fourchette d'objectif réaliste : autour de l'habitude, un peu au-dessus, jamais démesurée. */
export function targetRange(
  metric: QuestMetric,
  base: number,
): { min: number; max: number } {
  const def = METRICS[metric];
  if (metric === 'NO_SPEND_WEEKEND') return { min: 1, max: 1 };
  if (base <= 0) return { min: def.starter, max: def.starter };
  const min = Math.min(def.max, Math.max(1, Math.round(base)));
  const max = Math.min(def.max, Math.max(min + 1, Math.ceil(base * 1.5)));
  return { min, max: Math.max(min, max) };
}

export function clampTarget(
  metric: QuestMetric,
  base: number,
  proposed: number,
): number {
  const range = targetRange(metric, base);
  return Math.min(range.max, Math.max(range.min, Math.round(proposed)));
}

/** Récompense : selon l'effort, entre 40 et 150 XP, arrondie à 5. */
export function questReward(metric: QuestMetric, target: number): number {
  const raw = 25 + METRICS[metric].perUnit * target;
  return Math.min(150, Math.max(40, Math.round(raw / 5) * 5));
}

import { shiftDay, type LocalDay } from '../daily/day.js';
import type { ModuleKey } from '../modules/keys.js';
import { levelFromXp } from '../progress/level.js';
import { XP_RULES, type XpSourceKey } from '../progress/rules.js';

/**
 * Récap du mois écoulé (logique pure, testée), tiré de l'historique d'XP : jours actifs, plus
 * longue suite, XP et niveaux, ce qui a été fait par module. Propre à Armoni.
 */

export type RecapEvent = { source: XpSourceKey; day: LocalDay; amount: number };

export const RECAP_STATS = [
  'habits',
  'workouts',
  'reading',
  'books',
  'meals',
  'tasks',
  'mental',
  'sleep',
] as const;
export type RecapStat = (typeof RECAP_STATS)[number];

const STAT_OF: Partial<Record<XpSourceKey, RecapStat>> = {
  HABIT: 'habits',
  WORKOUT: 'workouts',
  READING: 'reading',
  BOOK_FINISHED: 'books',
  MEAL_COOKED: 'meals',
  TASK_DONE: 'tasks',
  MENTAL: 'mental',
  SLEEP: 'sleep',
};

const MODULE_OF: Partial<Record<XpSourceKey, ModuleKey>> = {
  HABIT: 'ROUTINES',
  WORKOUT: 'SPORT',
  READING: 'READING',
  BOOK_FINISHED: 'READING',
  MEAL_COOKED: 'FOOD',
  MENTAL: 'MENTAL',
  SLEEP: 'SLEEP',
  PETS: 'PETS',
  COUPLE: 'COUPLE',
  ENVELOPE_WEEK: 'BUDGET',
  SAVINGS_GOAL: 'BUDGET',
  TRIP: 'TRAVEL',
};

/** En dessous, rien à fêter : pas de récap. */
export const RECAP_MIN_DAYS = 3;

export type Recap = {
  /** « 2026-11 ». */
  month: string;
  days: number;
  activeDays: number;
  /** Plus longue suite de jours actifs dans le mois. */
  bestRun: number;
  xp: number;
  levelFrom: number;
  levelTo: number;
  notes: number;
  /** Module le plus présent (null : aucun). */
  top: ModuleKey | null;
  /** Ce qui a été fait, dans l'ordre d'affichage, sans les zéros. */
  stats: { key: RecapStat; count: number }[];
};

/** Mois précédant celui du jour : premier et dernier jour. */
export function previousMonth(today: LocalDay): {
  month: string;
  from: LocalDay;
  to: LocalDay;
} {
  const to = shiftDay(`${today.slice(0, 7)}-01`, -1);
  return { month: to.slice(0, 7), from: `${to.slice(0, 7)}-01`, to };
}

export function buildRecap(
  events: RecapEvent[],
  today: LocalDay,
  notes: number,
): Recap | null {
  const { month, from, to } = previousMonth(today);
  const inMonth = events.filter((e) => e.day >= from && e.day <= to);
  const active = new Set(
    inMonth.filter((e) => XP_RULES[e.source].action).map((e) => e.day),
  );
  if (active.size < RECAP_MIN_DAYS) return null;

  let bestRun = 0;
  let run = 0;
  let days = 0;
  for (let day = from; day <= to; day = shiftDay(day, 1)) {
    days += 1;
    run = active.has(day) ? run + 1 : 0;
    bestRun = Math.max(bestRun, run);
  }

  const before = events
    .filter((e) => e.day < from)
    .reduce((sum, e) => sum + e.amount, 0);
  const xp = inMonth.reduce((sum, e) => sum + e.amount, 0);

  const counts = new Map<RecapStat, number>();
  const byModule = new Map<ModuleKey, number>();
  for (const event of inMonth) {
    const stat = STAT_OF[event.source];
    if (stat) counts.set(stat, (counts.get(stat) ?? 0) + 1);
    const module = MODULE_OF[event.source];
    if (module) byModule.set(module, (byModule.get(module) ?? 0) + 1);
  }
  const top =
    [...byModule].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ??
    null;

  return {
    month,
    days,
    activeDays: active.size,
    bestRun,
    xp,
    levelFrom: levelFromXp(before),
    levelTo: levelFromXp(before + xp),
    notes,
    top,
    stats: RECAP_STATS.filter((key) => (counts.get(key) ?? 0) > 0).map(
      (key) => ({ key, count: counts.get(key)! }),
    ),
  };
}

import { shiftDay, type LocalDay } from '../daily/day.js';
import { JOKERS_PER_MONTH } from '../modules/routines/types.js';

/**
 * Série globale (logique pure, testée) : un jour « actif » = au moins une action utile.
 * Comme les routines : 2 jokers par mois civil, consommés automatiquement (dans l'ordre)
 * par un jour manqué, et la journée en cours ne casse jamais la série.
 */

export type GlobalStreak = {
  current: number;
  best: number;
  jokersLeft: number;
  /** Jokers utilisés ce mois-ci, par jour (affichage). */
  jokerDays: LocalDay[];
  /** Dernier jour couvert par un joker (tous mois confondus). */
  lastJoker: LocalDay | null;
  todayActive: boolean;
};

const monthOf = (day: LocalDay) => day.slice(0, 7);

export function globalStreak(
  active: ReadonlySet<LocalDay>,
  today: LocalDay,
): GlobalStreak {
  let first: LocalDay | null = null;
  for (const day of active)
    if (day <= today && (first === null || day < first)) first = day;
  const empty = {
    current: 0,
    best: 0,
    jokersLeft: JOKERS_PER_MONTH,
    jokerDays: [],
    lastJoker: null,
    todayActive: active.has(today),
  };
  if (first === null) return empty;

  const used = new Map<string, number>();
  const jokerDays: LocalDay[] = [];
  let lastJoker: LocalDay | null = null;
  let run = 0;
  let best = 0;
  for (let day = first; day <= today; day = shiftDay(day, 1)) {
    if (active.has(day)) {
      run += 1;
    } else if (day !== today) {
      const month = monthOf(day);
      const count = used.get(month) ?? 0;
      if (run > 0 && count < JOKERS_PER_MONTH) {
        used.set(month, count + 1);
        lastJoker = day;
        if (month === monthOf(today)) jokerDays.push(day);
      } else {
        run = 0;
      }
    }
    best = Math.max(best, run);
  }
  return {
    current: run,
    best,
    jokersLeft: Math.max(0, JOKERS_PER_MONTH - (used.get(monthOf(today)) ?? 0)),
    jokerDays,
    lastJoker,
    todayActive: active.has(today),
  };
}

/** Série des jours précédant `day` (sert au multiplicateur d'un gain de ce jour-là). */
export function priorStreak(
  active: ReadonlySet<LocalDay>,
  day: LocalDay,
): number {
  const before = new Set([...active].filter((value) => value < day));
  return globalStreak(before, day).current;
}

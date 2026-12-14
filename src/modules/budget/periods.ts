import { shiftDay, type LocalDay } from '../../daily/day.js';
import { weekStart } from '../routines/streak.js';

import type { BudgetPeriodKey } from './types.js';

export type Range = { from: LocalDay; to: LocalDay };

/** Mois `YYYY-MM` d'un jour. */
export const monthOf = (day: LocalDay) => day.slice(0, 7);

/** Nombre de jours d'un mois `YYYY-MM`. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Mois suivant / précédent (`YYYY-MM`). */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Période en cours (semaine du lundi au dimanche, ou mois civil) contenant `day`. */
export function periodRange(period: BudgetPeriodKey, day: LocalDay): Range {
  if (period === 'WEEK') {
    const from = weekStart(day);
    return { from, to: shiftDay(from, 6) };
  }
  const month = monthOf(day);
  return {
    from: `${month}-01`,
    to: `${month}-${String(daysInMonth(month)).padStart(2, '0')}`,
  };
}

/** Période précédente, pour la comparaison. */
export function previousRange(period: BudgetPeriodKey, day: LocalDay): Range {
  if (period === 'WEEK')
    return periodRange('WEEK', shiftDay(weekStart(day), -1));
  return periodRange('MONTH', `${shiftMonth(monthOf(day), -1)}-01`);
}

export const inRange = (day: LocalDay, range: Range) =>
  day >= range.from && day <= range.to;

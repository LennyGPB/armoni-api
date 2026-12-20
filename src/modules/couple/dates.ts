import { daysBetween, type LocalDay } from '../../daily/day.js';

/** Couple (logique pure, testée) : dates qui reviennent, comptes à rebours. */

export const DATE_KINDS = ['anniversary', 'birthday', 'other'] as const;
export type DateKind = (typeof DATE_KINDS)[number];

export const WISH_KINDS = ['outing', 'gift'] as const;
export type WishKind = (typeof WISH_KINDS)[number];

/** Prochaine fois : cette année, sinon la suivante (29 février → 28 les années courtes). */
export function nextOccurrence(
  day: LocalDay,
  yearly: boolean,
  today: LocalDay,
): LocalDay | null {
  if (!yearly || day >= today) return day >= today ? day : null;
  const [, month, date] = day.split('-').map(Number);
  const inYear = (year: number): LocalDay => {
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(date, last)).padStart(2, '0')}`;
  };
  const year = Number(today.slice(0, 4));
  return inYear(year) >= today ? inYear(year) : inYear(year + 1);
}

export function countdown(day: LocalDay, yearly: boolean, today: LocalDay) {
  const next = nextOccurrence(day, yearly, today);
  if (!next) return null;
  return {
    next,
    inDays: daysBetween(today, next),
    /** « 5 ans » ce jour-là (dates qui reviennent, déjà passées une fois). */
    years: Number(next.slice(0, 4)) - Number(day.slice(0, 4)),
  };
}

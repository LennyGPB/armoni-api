import { shiftDay, type LocalDay } from '../../daily/day.js';

import type { CheckItem } from './types.js';

export type TripPhase = 'IDEA' | 'UPCOMING' | 'ONGOING' | 'DONE';

/** Phase d'un voyage selon ses dates (sans dates : une idée). */
export function tripPhase(
  trip: {
    status: 'IDEA' | 'PLANNED';
    startDate: LocalDay | null;
    endDate: LocalDay | null;
  },
  today: LocalDay,
): TripPhase {
  if (trip.status === 'IDEA' || !trip.startDate) return 'IDEA';
  const end = trip.endDate ?? trip.startDate;
  if (today < trip.startDate) return 'UPCOMING';
  if (today > end) return 'DONE';
  return 'ONGOING';
}

/** Jours avant le départ (0 le jour même). */
export function daysUntil(start: LocalDay, today: LocalDay): number {
  return Math.round(
    (Date.parse(`${start}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) /
      86_400_000,
  );
}

/** Durée en jours (dates comprises). */
export function tripLength(start: LocalDay, end: LocalDay | null): number {
  return daysUntil(end ?? start, start) + 1;
}

/** Jour d'itinéraire en cours (1 = jour du départ), ou null hors voyage. */
export function itineraryDayIndex(
  start: LocalDay,
  end: LocalDay | null,
  today: LocalDay,
): number | null {
  if (today < start || today > (end ?? start)) return null;
  return daysUntil(today, start) + 1;
}

/** Date du n-ième jour du voyage. */
export const dayDate = (start: LocalDay, day: number) =>
  shiftDay(start, day - 1);

/** Préparation (0 à 1) : bagages et papiers cochés, plus une réservation au moins. */
export function preparation(
  packing: CheckItem[],
  papers: CheckItem[],
  bookings: number,
): number {
  const items = [...packing, ...papers];
  const done = items.filter((i) => i.checked).length + (bookings > 0 ? 1 : 0);
  const total = items.length + 1;
  return total > 0 ? done / total : 0;
}

/** Ce qui reste à préparer (pour le brief). */
export function remaining(
  packing: CheckItem[],
  papers: CheckItem[],
  bookings: number,
) {
  return {
    papers: papers.filter((p) => !p.checked).length,
    packing: packing.filter((p) => !p.checked).length,
    bookings,
  };
}

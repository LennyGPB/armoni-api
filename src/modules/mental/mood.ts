import type { LocalDay } from '../../daily/day.js';

/** Humeur (logique pure, testée) : de 1 (difficile) à 5 (super). Bien-être, jamais médical. */

export const MOOD_TAGS = [
  'work',
  'people',
  'rest',
  'body',
  'money',
  'love',
] as const;
export type MoodTag = (typeof MOOD_TAGS)[number];

/** Le mot du check-in du soir vaut une humeur : on ne la redemande pas. */
const CHECKIN_MOODS: Record<string, number> = {
  great: 5,
  productive: 4,
  calm: 4,
  busy: 3,
  meh: 2,
  tiring: 2,
};

export function moodFromCheckin(
  mood: string,
  energy: number | null,
): number | null {
  const known = CHECKIN_MOODS[mood];
  if (known) return known;
  // Mot libre : on ne l'interprète pas, seule l'énergie parle.
  return energy;
}

/** À partir de ce nombre de choses prévues, la journée est chargée. */
export const BUSY_LOAD = 5;

export type MentalDay = { day: LocalDay; mood: number | null; load: number };

const average = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const round = (value: number) => Math.round(value * 10) / 10;

/** Humeur les jours chargés / les jours légers (3 jours de chaque au moins). */
export function loadInsight(
  days: readonly MentalDay[],
): { busy: number; light: number } | null {
  const moods = (busy: boolean) =>
    days.flatMap((d) =>
      d.mood !== null && d.load >= BUSY_LOAD === busy ? [d.mood] : [],
    );
  const busy = moods(true);
  const light = moods(false);
  if (busy.length < 3 || light.length < 3) return null;
  return { busy: round(average(busy)), light: round(average(light)) };
}

/** Période difficile : les 5 dernières humeurs notées sont toutes basses. */
export function needsSupport(days: readonly MentalDay[]): boolean {
  const noted = days.flatMap((d) => (d.mood === null ? [] : [d.mood]));
  const last = noted.slice(-5);
  return last.length === 5 && last.every((mood) => mood <= 2);
}

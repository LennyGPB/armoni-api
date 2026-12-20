import type { LocalDay } from '../../daily/day.js';

/** Sommeil (logique pure, testée) : durées, rythme réel, tendances. Bien-être, jamais médical. */

export const SLEEP_FACTORS = [
  'screens',
  'coffee',
  'stress',
  'lateMeal',
  'alcohol',
] as const;
export type SleepFactor = (typeof SLEEP_FACTORS)[number];
export type TrendFactor = SleepFactor | 'sport';

export type Night = {
  day: LocalDay;
  bedTime: string | null;
  wakeTime: string | null;
  durationMin: number | null;
  quality: number | null;
  factors: readonly string[];
  /** Une séance de sport la veille (module Sport). */
  sport: boolean;
};

const minutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const toTime = (value: number) => {
  const wrapped = ((value % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
};

export function shiftTime(time: string, by: number): string {
  return toTime(minutes(time) + by);
}

/** Durée d'une nuit (passe minuit), null si ce n'est pas une nuit plausible (30 min à 16 h). */
export function nightDuration(
  bedTime: string,
  wakeTime: string,
): number | null {
  const duration = (minutes(wakeTime) - minutes(bedTime) + 1440) % 1440;
  return duration >= 30 && duration <= 16 * 60 ? duration : null;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

/** Nuits nécessaires avant de parler de « rythme ». */
export const RHYTHM_NIGHTS = 5;

/** Heures habituelles sur les 14 dernières nuits : la médiane, insensible à une nuit blanche. */
export function usualRhythm(
  nights: readonly Night[],
): { bedTime: string; wakeTime: string; durationMin: number } | null {
  const known = [...nights]
    .sort((a, b) => a.day.localeCompare(b.day))
    .flatMap((n) =>
      n.bedTime && n.wakeTime && n.durationMin !== null
        ? [{ bed: n.bedTime, wake: n.wakeTime, duration: n.durationMin }]
        : [],
    )
    .slice(-14);
  if (known.length < RHYTHM_NIGHTS) return null;
  // Comptées depuis midi : 23:30 et 00:30 restent voisines.
  const bed = median(known.map((n) => (minutes(n.bed) - 720 + 1440) % 1440));
  return {
    bedTime: toTime(bed + 720),
    wakeTime: toTime(median(known.map((n) => minutes(n.wake)))),
    durationMin: median(known.map((n) => n.duration)),
  };
}

const quarter = (value: number) => Math.round(value / 15) * 15;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Brief un quart d'heure après le réveil, check-in une heure avant le coucher (même jour local). */
export function dailyTimesFor(rhythm: { bedTime: string; wakeTime: string }): {
  briefTime: string;
  checkinTime: string;
} {
  const wake = minutes(rhythm.wakeTime);
  const bed = (minutes(rhythm.bedTime) - 720 + 1440) % 1440;
  return {
    briefTime: toTime(clamp(quarter(wake + 15), 5 * 60, 12 * 60)),
    checkinTime: toTime(clamp(quarter(bed + 720 - 60), 19 * 60, 23 * 60 + 45)),
  };
}

export type Trend = {
  factor: TrendFactor;
  nights: number;
  /** Écart de durée avec / sans, en minutes (null : pas assez d'heures connues). */
  minutes: number | null;
  /** Écart de qualité (échelle de 1 à 3). */
  quality: number | null;
  effect: 'better' | 'worse';
};

const MIN_NIGHTS = 3;

function gap(withIt: number[], without: number[]): number | null {
  if (withIt.length < MIN_NIGHTS || without.length < MIN_NIGHTS) return null;
  const average = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  return average(withIt) - average(without);
}

/**
 * Ce qui change les nuits : avec / sans chaque facteur, 3 nuits de chaque au moins et un écart
 * net (15 min ou un tiers de cran de qualité). La qualité ressentie l'emporte sur la durée.
 */
export function sleepTrends(nights: readonly Night[]): Trend[] {
  const factors: TrendFactor[] = [...SLEEP_FACTORS, 'sport'];
  return factors
    .flatMap((factor): Trend[] => {
      const has = (n: Night) =>
        factor === 'sport' ? n.sport : n.factors.includes(factor);
      const values = (present: boolean, key: 'durationMin' | 'quality') =>
        nights.flatMap((n) =>
          has(n) === present && n[key] !== null ? [n[key]] : [],
        );
      const duration = gap(
        values(true, 'durationMin'),
        values(false, 'durationMin'),
      );
      const quality = gap(values(true, 'quality'), values(false, 'quality'));
      const clearMinutes =
        duration !== null && Math.abs(duration) >= 15
          ? Math.round(duration / 5) * 5
          : null;
      const clearQuality =
        quality !== null && Math.abs(quality) >= 0.33
          ? Math.round(quality * 10) / 10
          : null;
      const main = clearQuality ?? clearMinutes;
      if (main === null) return [];
      return [
        {
          factor,
          nights: nights.filter(has).length,
          minutes: clearMinutes,
          quality: clearQuality,
          effect: main > 0 ? 'better' : 'worse',
        },
      ];
    })
    .sort(
      (a, b) =>
        Math.abs(b.quality ?? 0) - Math.abs(a.quality ?? 0) ||
        Math.abs(b.minutes ?? 0) - Math.abs(a.minutes ?? 0),
    )
    .slice(0, 3);
}

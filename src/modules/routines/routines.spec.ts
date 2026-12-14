import { describe, expect, it } from 'vitest';

import { suggestAdjustment } from './adjust.js';
import { isReadingHabit, matchHabit } from './match.js';
import type { HabitHistory } from './streak.js';

const habits = [
  { id: 'h1', name: 'Méditer 10 minutes' },
  { id: 'h2', name: 'Lire dix pages de mon livre' },
  { id: 'h3', name: 'Sport' },
  { id: 'h4', name: 'Planifier ma journée' },
];

describe('retrouver une habitude', () => {
  it('avec un nom approximatif', () => {
    expect(matchHabit('médité', habits)).toEqual({
      kind: 'one',
      habit: habits[0],
    });
    expect(matchHabit("j'ai fait ma lecture", habits)).toEqual({
      kind: 'one',
      habit: habits[1],
    });
    expect(matchHabit('lu mon livre', habits)).toEqual({
      kind: 'one',
      habit: habits[1],
    });
    expect(matchHabit('mon sport', habits)).toEqual({
      kind: 'one',
      habit: habits[2],
    });
  });

  it("propose de choisir quand c'est ambigu", () => {
    const two = [
      { id: 'a', name: 'Méditer le matin' },
      { id: 'b', name: 'Méditer le soir' },
    ];
    expect(matchHabit('méditation', two)).toMatchObject({ kind: 'ambiguous' });
  });

  it('ne trouve rien pour une habitude inconnue', () => {
    expect(matchHabit("boire 2 L d'eau", habits)).toEqual({ kind: 'none' });
  });

  it('reconnaît une habitude de lecture', () => {
    expect(isReadingHabit('Lire dix pages')).toBe(true);
    expect(isReadingHabit('Lecture du soir')).toBe(true);
    expect(isReadingHabit('Sport')).toBe(false);
  });
});

const history = (
  checks: string[],
  extra: Partial<HabitHistory & { targetMinutes: number | null }> = {},
) => ({
  frequency: 'DAILY' as const,
  timesPerWeek: null,
  weekdays: [],
  startDay: '2026-10-01',
  pauses: [],
  checks: new Set(checks),
  targetMinutes: null as number | null,
  ...extra,
});

describe("suggestion d'allègement", () => {
  it('quotidienne très peu tenue → 3 fois par semaine', () => {
    expect(
      suggestAdjustment(history(['2026-11-20']), '2026-11-30', null),
    ).toEqual({
      kind: 'frequency',
      timesPerWeek: 3,
    });
  });

  it("rien si l'habitude est bien tenue, trop récente, ou si la suggestion vient d'être ignorée", () => {
    const all: string[] = [];
    for (let d = 1; d <= 29; d += 1)
      all.push(`2026-11-${String(d).padStart(2, '0')}`);
    expect(suggestAdjustment(history(all), '2026-11-30', null)).toBeNull();
    expect(
      suggestAdjustment(
        history([], { startDay: '2026-11-20' }),
        '2026-11-30',
        null,
      ),
    ).toBeNull();
    expect(
      suggestAdjustment(history([]), '2026-11-30', '2026-11-25'),
    ).toBeNull();
  });

  it('déjà peu fréquente : raccourcir, puis mettre en pause', () => {
    const weekly = { frequency: 'WEEKLY' as const, timesPerWeek: 1 };
    expect(
      suggestAdjustment(
        history([], { ...weekly, targetMinutes: 30 }),
        '2026-11-30',
        null,
      ),
    ).toEqual({
      kind: 'duration',
      minutes: 15,
    });
    expect(suggestAdjustment(history([], weekly), '2026-11-30', null)).toEqual({
      kind: 'pause',
    });
  });
});

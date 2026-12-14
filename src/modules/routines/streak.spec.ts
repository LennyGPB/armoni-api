import { describe, expect, it } from 'vitest';

import {
  dayStatuses,
  isDueToday,
  isoWeekday,
  regularity,
  streakInfo,
  type HabitHistory,
} from './streak.js';

const daily = (
  checks: string[],
  extra: Partial<HabitHistory> = {},
): HabitHistory => ({
  frequency: 'DAILY',
  timesPerWeek: null,
  weekdays: [],
  startDay: '2026-11-01',
  pauses: [],
  checks: new Set(checks),
  ...extra,
});

/** Tous les jours de `from` à `to` inclus. */
function range(from: string, to: string): string[] {
  const days: string[] = [];
  for (
    let d = new Date(`${from}T12:00:00Z`);
    d <= new Date(`${to}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1)
  )
    days.push(d.toISOString().slice(0, 10));
  return days;
}

describe('séries quotidiennes', () => {
  it("compte les jours faits, aujourd'hui en cours ne casse pas la série", () => {
    const history = daily(range('2026-11-20', '2026-11-29'));
    expect(streakInfo(history, '2026-11-30').current).toBe(10);
    expect(dayStatuses(history, '2026-11-30').get('2026-11-30')).toBe(
      'pending',
    );
  });

  it("aujourd'hui fait compte dans la série", () => {
    expect(
      streakInfo(daily(range('2026-11-28', '2026-11-30')), '2026-11-30')
        .current,
    ).toBe(3);
  });

  it('un raté consomme un joker et la série continue (2 par mois)', () => {
    const checks = range('2026-11-20', '2026-11-29').filter(
      (d) => d !== '2026-11-25',
    );
    const info = streakInfo(
      daily(checks, { startDay: '2026-11-20' }),
      '2026-11-30',
    );
    expect(info.current).toBe(9);
    expect(info.jokersLeft).toBe(1);
  });

  it('au-delà de 2 ratés dans le mois, la série casse', () => {
    const checks = range('2026-11-20', '2026-11-29').filter(
      (d) => !['2026-11-22', '2026-11-24', '2026-11-26'].includes(d),
    );
    const history = daily(checks, { startDay: '2026-11-20' });
    expect(dayStatuses(history, '2026-11-30').get('2026-11-26')).toBe('missed');
    expect(streakInfo(history, '2026-11-30')).toMatchObject({
      current: 3,
      jokersLeft: 0,
    });
  });

  it('les jokers repartent à 2 chaque mois', () => {
    const history = daily(['2026-12-02'], { startDay: '2026-11-29' });
    // 29 et 30 nov. ratés (2 jokers de novembre), 1er déc. raté (1er joker de décembre).
    expect(streakInfo(history, '2026-12-03')).toMatchObject({
      current: 1,
      jokersLeft: 1,
    });
  });

  it("signale une série qui se joue aujourd'hui (plus de joker)", () => {
    const checks = range('2026-11-20', '2026-11-29').filter(
      (d) => !['2026-11-21', '2026-11-23'].includes(d),
    );
    const info = streakInfo(
      daily(checks, { startDay: '2026-11-20' }),
      '2026-11-30',
    );
    expect(info).toMatchObject({ jokersLeft: 0, atRisk: true });
  });

  it('ignore les jours en pause', () => {
    const checks = [
      ...range('2026-11-20', '2026-11-22'),
      ...range('2026-11-27', '2026-11-29'),
    ];
    const history = daily(checks, {
      startDay: '2026-11-20',
      pauses: [{ from: '2026-11-23', to: '2026-11-26' }],
    });
    expect(streakInfo(history, '2026-11-30')).toMatchObject({
      current: 6,
      jokersLeft: 2,
    });
  });
});

describe('jours précis', () => {
  it('ne compte que les jours prévus (lundi, mercredi, vendredi)', () => {
    expect(isoWeekday('2026-11-30')).toBe(1); // lundi
    const history: HabitHistory = {
      ...daily(['2026-11-23', '2026-11-25', '2026-11-27']),
      frequency: 'WEEKDAYS',
      weekdays: [1, 3, 5],
      startDay: '2026-11-23',
    };
    expect(streakInfo(history, '2026-11-30').current).toBe(3);
    expect(isDueToday(history, '2026-11-30')).toBe(true);
    expect(isDueToday(history, '2026-12-01')).toBe(false);
  });
});

describe('X fois par semaine', () => {
  const weekly = (checks: string[]): HabitHistory => ({
    ...daily(checks),
    frequency: 'WEEKLY',
    timesPerWeek: 3,
    startDay: '2026-11-09',
  });

  it('compte les semaines réussies, la semaine en cours ne casse pas', () => {
    const history = weekly([
      '2026-11-09',
      '2026-11-11',
      '2026-11-13',
      '2026-11-16',
      '2026-11-18',
      '2026-11-20',
      '2026-11-23',
      '2026-11-24',
      '2026-11-26',
    ]);
    expect(streakInfo(history, '2026-11-30')).toMatchObject({
      current: 3,
      unit: 'weeks',
    });
  });

  it('une semaine ratée consomme un joker', () => {
    const history = weekly([
      '2026-11-09',
      '2026-11-11',
      '2026-11-13',
      '2026-11-16',
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
    ]);
    expect(streakInfo(history, '2026-11-30')).toMatchObject({
      current: 2,
      jokersLeft: 1,
    });
  });

  it("reste prévue tant que l'objectif de la semaine n'est pas atteint", () => {
    expect(isDueToday(weekly(['2026-11-30']), '2026-11-30')).toBe(true);
    expect(isDueToday(weekly([]), '2026-11-30')).toBe(true);
  });
});

describe('régularité', () => {
  it('rapporte les jours faits aux jours prévus', () => {
    const checks = range('2026-11-01', '2026-11-29').filter(
      (_, i) => i % 2 === 0,
    );
    const rate = regularity(daily(checks), '2026-11-30', 28);
    expect(rate).toBeGreaterThan(0.45);
    expect(rate).toBeLessThan(0.55);
  });
});

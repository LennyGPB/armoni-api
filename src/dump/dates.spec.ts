import { describe, expect, it } from 'vitest';

import {
  normalizeTime,
  resolveDateRef,
  toInstant,
  type DateRef,
} from './dates.js';

// Mercredi 25 novembre 2026, 10 h à Paris.
const now = new Date('2026-11-25T09:00:00Z');
const timeZone = 'Europe/Paris';

const EMPTY: DateRef = {
  day: null,
  inDays: null,
  inWeeks: null,
  weekday: null,
  weekOffset: null,
  date: null,
  time: null,
  partOfDay: null,
};

function resolve(
  ref: Partial<DateRef>,
  direction: 'future' | 'past' = 'future',
) {
  return resolveDateRef({ ...EMPTY, ...ref }, { now, timeZone, direction });
}

describe('resolveDateRef', () => {
  it('renvoie null sans référence', () => {
    expect(
      resolveDateRef(null, { now, timeZone, direction: 'future' }),
    ).toBeNull();
    expect(resolve({})).toBeNull();
  });

  it('résout les jours nommés', () => {
    expect(resolve({ day: 'today' })).toEqual({
      date: '2026-11-25',
      time: null,
    });
    expect(resolve({ day: 'tomorrow' })?.date).toBe('2026-11-26');
    expect(resolve({ day: 'day_after_tomorrow' })?.date).toBe('2026-11-27');
    expect(resolve({ day: 'yesterday' })?.date).toBe('2026-11-24');
    expect(resolve({ day: 'day_before_yesterday' })?.date).toBe('2026-11-23');
  });

  it('résout les décalages en jours et en semaines', () => {
    expect(resolve({ inDays: 3 })?.date).toBe('2026-11-28');
    expect(resolve({ inDays: -2 })?.date).toBe('2026-11-23');
    expect(resolve({ inWeeks: 2 })?.date).toBe('2026-12-09');
    expect(resolve({ inDays: 2.7 })?.date).toBe('2026-11-27');
  });

  it('« samedi » = le prochain samedi pour une tâche, le dernier pour un journal', () => {
    expect(resolve({ weekday: 'saturday' })?.date).toBe('2026-11-28');
    expect(resolve({ weekday: 'saturday' }, 'past')?.date).toBe('2026-11-21');
    expect(resolve({ weekday: 'monday' }, 'past')?.date).toBe('2026-11-23');
  });

  it('le jour courant désigne la semaine suivante (futur) ou précédente (passé)', () => {
    expect(resolve({ weekday: 'wednesday' })?.date).toBe('2026-12-02');
    expect(resolve({ weekday: 'wednesday' }, 'past')?.date).toBe('2026-11-18');
  });

  it('respecte next / last explicites', () => {
    expect(resolve({ weekday: 'friday', weekOffset: 'next' })?.date).toBe(
      '2026-11-27',
    );
    expect(resolve({ weekday: 'sunday', weekOffset: 'last' })?.date).toBe(
      '2026-11-22',
    );
  });

  it('résout les dates explicites, avec ou sans année', () => {
    expect(resolve({ date: '12-03' })?.date).toBe('2026-12-03');
    expect(resolve({ date: '2027-01-15' })?.date).toBe('2027-01-15');
    // Sans année : prochaine occurrence (futur), dernière (passé).
    expect(resolve({ date: '01-10' })?.date).toBe('2027-01-10');
    expect(resolve({ date: '12-24' }, 'past')?.date).toBe('2025-12-24');
    expect(resolve({ date: '02-30' })).toBeNull();
  });

  it("gère l'heure exacte et les moments de la journée", () => {
    expect(resolve({ day: 'tomorrow', time: '9h' })).toEqual({
      date: '2026-11-26',
      time: '09:00',
    });
    expect(resolve({ day: 'today', partOfDay: 'evening' })).toEqual({
      date: '2026-11-25',
      time: '19:00',
    });
    expect(
      resolve({ day: 'today', partOfDay: 'evening', time: '21:15' })?.time,
    ).toBe('21:15');
  });

  it("heure seule : aujourd'hui si elle est à venir, sinon demain (tâche)", () => {
    expect(resolve({ time: '18:00' })).toEqual({
      date: '2026-11-25',
      time: '18:00',
    });
    expect(resolve({ time: '08:00' })).toEqual({
      date: '2026-11-26',
      time: '08:00',
    });
  });

  it("calcule « aujourd'hui » dans le fuseau de l'utilisateur", () => {
    // 23 h 30 UTC le 25 = déjà le 26 à Paris, encore le 25 à New York.
    const lateNow = new Date('2026-11-25T23:30:00Z');
    const ref = { ...EMPTY, day: 'today' as const };
    expect(
      resolveDateRef(ref, { now: lateNow, timeZone, direction: 'future' })
        ?.date,
    ).toBe('2026-11-26');
    expect(
      resolveDateRef(ref, {
        now: lateNow,
        timeZone: 'America/New_York',
        direction: 'future',
      })?.date,
    ).toBe('2026-11-25');
  });

  it("traverse correctement le changement d'heure", () => {
    const march = new Date('2027-03-27T10:00:00Z'); // samedi, la veille du passage à l'heure d'été
    expect(
      resolveDateRef(
        { ...EMPTY, day: 'tomorrow' },
        { now: march, timeZone, direction: 'future' },
      )?.date,
    ).toBe('2027-03-28');
  });
});

describe('normalizeTime', () => {
  it('normalise les formats courants', () => {
    expect(normalizeTime('9h')).toBe('09:00');
    expect(normalizeTime('18h30')).toBe('18:30');
    expect(normalizeTime('7:5')).toBe('07:05');
    expect(normalizeTime('25:00')).toBeNull();
    expect(normalizeTime('demain')).toBeNull();
    expect(normalizeTime(null)).toBeNull();
  });
});

describe('toInstant', () => {
  it('convertit une date/heure locale en instant UTC', () => {
    expect(toInstant('2026-11-28', '09:00', timeZone).toISOString()).toBe(
      '2026-11-28T08:00:00.000Z',
    );
    expect(toInstant('2026-07-14', null, timeZone).toISOString()).toBe(
      '2026-07-13T22:00:00.000Z',
    );
  });
});

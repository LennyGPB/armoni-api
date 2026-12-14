import { describe, expect, it } from 'vitest';

import {
  dayBounds,
  defaultDailyTimes,
  isAfterLocalTime,
  isDueInWindow,
  localDay,
  localInstant,
  localTime,
  shiftDay,
} from './day.js';

const PARIS = 'Europe/Paris';
const NY = 'America/New_York';
const TOKYO = 'Asia/Tokyo';

describe('jour local', () => {
  it('dépend du fuseau autour de minuit UTC', () => {
    const now = new Date('2026-11-27T23:30:00Z');
    expect(localDay(now, PARIS)).toBe('2026-11-28');
    expect(localDay(now, NY)).toBe('2026-11-27');
    expect(localDay(now, TOKYO)).toBe('2026-11-28');
    expect(localTime(now, PARIS)).toBe('00:30');
  });

  it("décale les jours sans être perturbé par les changements d'heure", () => {
    expect(shiftDay('2026-03-28', 1)).toBe('2026-03-29');
    expect(shiftDay('2026-03-29', 1)).toBe('2026-03-30');
    expect(shiftDay('2026-01-01', -1)).toBe('2025-12-31');
  });

  it("donne des journées de 23 h et 25 h aux changements d'heure (Paris)", () => {
    const spring = dayBounds('2026-03-29', PARIS);
    expect((spring.end.getTime() - spring.start.getTime()) / 3_600_000).toBe(
      23,
    );
    const autumn = dayBounds('2026-10-25', PARIS);
    expect((autumn.end.getTime() - autumn.start.getTime()) / 3_600_000).toBe(
      25,
    );
  });

  it("compare l'heure locale à une heure cible", () => {
    const now = new Date('2026-11-27T21:45:00Z'); // 22:45 à Paris
    expect(isAfterLocalTime(now, PARIS, '22:30')).toBe(true);
    expect(isAfterLocalTime(now, PARIS, '23:00')).toBe(false);
  });
});

describe('fenêtre du cron (toutes les 15 min)', () => {
  it('déclenche une seule fois par heure cible', () => {
    const due = (iso: string) => isDueInWindow(new Date(iso), PARIS, '07:00');
    expect(due('2026-11-27T05:59:00Z')).toBe(false); // 06:59
    expect(due('2026-11-27T06:00:00Z')).toBe(true); // 07:00
    expect(due('2026-11-27T06:14:00Z')).toBe(true); // 07:14
    expect(due('2026-11-27T06:15:00Z')).toBe(false); // 07:15
  });

  it('suit le fuseau de chaque utilisateur', () => {
    const now = new Date('2026-11-27T12:00:00Z');
    expect(isDueInWindow(now, NY, '07:00')).toBe(true); // 07:00 à New York
    expect(isDueInWindow(now, PARIS, '07:00')).toBe(false); // 13:00 à Paris
  });

  it("reste à la bonne heure locale après le passage à l'heure d'été", () => {
    // 29 mars 2026 : 07:00 à Paris = 05:00 UTC (UTC+2), la veille 06:00 UTC (UTC+1).
    expect(
      isDueInWindow(new Date('2026-03-29T05:05:00Z'), PARIS, '07:00'),
    ).toBe(true);
    expect(
      isDueInWindow(new Date('2026-03-28T06:05:00Z'), PARIS, '07:00'),
    ).toBe(true);
    expect(
      isDueInWindow(new Date('2026-03-29T06:05:00Z'), PARIS, '07:00'),
    ).toBe(false);
  });

  it("déclenche une heure qui n'existe pas juste après le saut", () => {
    // 02:30 n'existe pas le 29 mars 2026 à Paris : déclenché à 03:30 locale (01:30 UTC).
    const target = localInstant('2026-03-29', '02:30', PARIS);
    expect(isDueInWindow(target, PARIS, '02:30')).toBe(true);
  });

  it("gère l'heure d'hiver (heure répétée) sans double déclenchement le même jour", () => {
    // 25 oct. 2026 : 02:30 existe deux fois ; on ne retient que la première occurrence.
    const first = new Date('2026-10-25T00:30:00Z'); // 02:30 UTC+2
    const second = new Date('2026-10-25T01:30:00Z'); // 02:30 UTC+1
    const fires = [first, second].filter((now) =>
      isDueInWindow(now, PARIS, '02:30'),
    );
    expect(fires).toHaveLength(1);
  });
});

describe('heures par défaut', () => {
  it("suivent le rythme de l'onboarding", () => {
    expect(defaultDailyTimes('early')).toEqual({
      briefTime: '07:00',
      checkinTime: '22:00',
    });
    expect(defaultDailyTimes('late')).toEqual({
      briefTime: '09:00',
      checkinTime: '23:30',
    });
    expect(defaultDailyTimes(null)).toEqual({
      briefTime: '08:00',
      checkinTime: '22:30',
    });
  });
});

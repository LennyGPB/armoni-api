import { describe, expect, it } from 'vitest';

import { buildRecap, previousMonth, type RecapEvent } from './recap.js';

const ev = (
  day: string,
  source: RecapEvent['source'] = 'HABIT',
  amount = 10,
): RecapEvent => ({ source, day, amount });

describe('récap du mois', () => {
  it('prend le mois précédent, même en janvier', () => {
    expect(previousMonth('2027-01-03')).toEqual({
      month: '2026-12',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(previousMonth('2026-03-01').to).toBe('2026-02-28');
  });

  it('rien à fêter sous 3 jours actifs', () => {
    expect(
      buildRecap([ev('2026-11-02'), ev('2026-11-05')], '2026-12-01', 0),
    ).toBeNull();
  });

  it('compte jours, suite, XP, niveaux et module le plus présent', () => {
    const recap = buildRecap(
      [
        ev('2026-10-30', 'HABIT', 500),
        ev('2026-11-01'),
        ev('2026-11-02', 'WORKOUT', 20),
        ev('2026-11-03', 'WORKOUT', 20),
        ev('2026-11-03'),
        ev('2026-11-10', 'READING', 15),
        ev('2026-11-12', 'PREMIUM', 50),
        ev('2026-12-01'),
      ],
      '2026-12-02',
      4,
    )!;
    expect(recap.month).toBe('2026-11');
    expect(recap.days).toBe(30);
    expect(recap.activeDays).toBe(4);
    expect(recap.bestRun).toBe(3);
    expect(recap.xp).toBe(125);
    expect(recap.levelTo).toBeGreaterThanOrEqual(recap.levelFrom);
    expect(recap.notes).toBe(4);
    expect(recap.stats).toEqual([
      { key: 'habits', count: 2 },
      { key: 'workouts', count: 2 },
      { key: 'reading', count: 1 },
    ]);
    expect(recap.top).toBe('ROUTINES');
  });
});

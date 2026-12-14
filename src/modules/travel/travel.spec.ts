import { describe, expect, it } from 'vitest';

import {
  daysUntil,
  itineraryDayIndex,
  preparation,
  tripLength,
  tripPhase,
} from './status.js';

const trip = (
  startDate: string | null,
  endDate: string | null,
  status: 'IDEA' | 'PLANNED' = 'PLANNED',
) => ({ status, startDate, endDate });

describe("phase d'un voyage", () => {
  it('idée sans dates, à venir, en cours, passé', () => {
    expect(tripPhase(trip(null, null, 'IDEA'), '2026-12-02')).toBe('IDEA');
    expect(tripPhase(trip('2027-03-12', '2027-03-16'), '2026-12-02')).toBe(
      'UPCOMING',
    );
    expect(tripPhase(trip('2026-12-01', '2026-12-05'), '2026-12-02')).toBe(
      'ONGOING',
    );
    expect(tripPhase(trip('2026-11-01', '2026-11-05'), '2026-12-02')).toBe(
      'DONE',
    );
  });
});

describe('dates', () => {
  it("compte à rebours, durée et jour d'itinéraire", () => {
    expect(daysUntil('2027-03-12', '2027-03-01')).toBe(11);
    expect(daysUntil('2026-12-02', '2026-12-02')).toBe(0);
    expect(tripLength('2027-03-12', '2027-03-16')).toBe(5);
    expect(itineraryDayIndex('2026-12-01', '2026-12-05', '2026-12-03')).toBe(3);
    expect(
      itineraryDayIndex('2026-12-01', '2026-12-05', '2026-12-08'),
    ).toBeNull();
  });

  it("passe le changement d'heure sans décaler les jours", () => {
    expect(daysUntil('2027-03-30', '2027-03-27')).toBe(3);
  });
});

describe('préparation', () => {
  it('compte bagages, papiers et au moins une réservation', () => {
    const item = (checked: boolean) => ({
      id: String(Math.random()),
      label: 'x',
      category: 'other' as const,
      checked,
    });
    expect(preparation([item(true), item(false)], [item(true)], 0)).toBeCloseTo(
      2 / 4,
    );
    expect(preparation([item(true)], [item(true)], 2)).toBe(1);
    expect(preparation([], [], 0)).toBe(0);
  });
});

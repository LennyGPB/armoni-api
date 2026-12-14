import { describe, expect, it } from 'vitest';

import { postponedDate, sortDayTasks } from './tasks.js';

describe("report d'une tâche", () => {
  it('passe au lendemain à la même heure locale', () => {
    expect(
      postponedDate('14:30', '2026-11-27', 'Europe/Paris').toISOString(),
    ).toBe('2026-11-28T13:30:00.000Z');
  });

  it('sans heure : début du lendemain', () => {
    expect(
      postponedDate(null, '2026-11-27', 'Europe/Paris').toISOString(),
    ).toBe('2026-11-27T23:00:00.000Z');
  });

  it("garde l'heure locale à travers un changement d'heure", () => {
    // Le 29 mars 2026, Paris passe en UTC+2 : 09:00 locale = 07:00 UTC.
    expect(
      postponedDate('09:00', '2026-03-28', 'Europe/Paris').toISOString(),
    ).toBe('2026-03-29T07:00:00.000Z');
  });
});

describe('programme du jour', () => {
  it('trie par heure, puis les tâches sans heure', () => {
    const sorted = sortDayTasks([
      { title: 'Banque', time: null },
      { title: 'Sport', time: '18:00' },
      { title: 'Appel', time: '09:30' },
      { title: 'Achats', time: null },
    ]);
    expect(sorted.map((task) => task.title)).toEqual([
      'Appel',
      'Sport',
      'Achats',
      'Banque',
    ]);
  });
});

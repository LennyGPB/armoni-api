import { describe, expect, it, vi } from 'vitest';

import { findOrCreate, singleFlight } from './once.js';

class Conflict extends Error {}

/** Table en mémoire avec contrainte d'unicité, comme `@@unique([userId, date])`. */
function fakeTable() {
  const rows = new Map<string, { id: string; key: string }>();
  let next = 0;
  return {
    rows,
    find: async (key: string) => rows.get(key) ?? null,
    create: async (key: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (rows.has(key)) throw new Conflict();
      const row = { id: `brief_${++next}`, key };
      rows.set(key, row);
      return row;
    },
  };
}

describe('génération idempotente du brief', () => {
  it("deux déclenchements simultanés ne créent qu'un brief", async () => {
    const table = fakeTable();
    const prepare = vi.fn(async () => 'draft');
    const run = () =>
      findOrCreate({
        find: () => table.find('u1:2026-11-27'),
        prepare,
        create: () => table.create('u1:2026-11-27'),
        isConflict: (error) => error instanceof Conflict,
      });
    const [a, b] = await Promise.all([run(), run()]);
    expect(table.rows.size).toBe(1);
    expect(a.record.id).toBe(b.record.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
  });

  it("ne prépare rien (pas d'appel IA) si le brief existe déjà", async () => {
    const table = fakeTable();
    await table.create('u1:2026-11-27');
    const prepare = vi.fn(async () => 'draft');
    const result = await findOrCreate({
      find: () => table.find('u1:2026-11-27'),
      prepare,
      create: () => table.create('u1:2026-11-27'),
      isConflict: (error) => error instanceof Conflict,
    });
    expect(result.created).toBe(false);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('propage une vraie erreur (pas un conflit)', async () => {
    await expect(
      findOrCreate({
        find: async () => null,
        prepare: async () => 'draft',
        create: async () => {
          throw new Error('db down');
        },
        isConflict: (error) => error instanceof Conflict,
      }),
    ).rejects.toThrow('db down');
  });

  it("partage un seul calcul entre appels simultanés d'un même processus", async () => {
    const flight = singleFlight<number>();
    const work = vi.fn(async () => 42);
    const results = await Promise.all([
      flight('k', work),
      flight('k', work),
      flight('k', work),
    ]);
    expect(results).toEqual([42, 42, 42]);
    expect(work).toHaveBeenCalledTimes(1);
  });
});

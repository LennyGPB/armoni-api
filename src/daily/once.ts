/**
 * Création idempotente : relit d'abord ; sinon prépare (coûteux : faits + IA) puis crée.
 * Si un autre déclenchement a créé entre-temps (conflit d'unicité), on relit et on renvoie
 * l'existant : un seul enregistrement par clé, quel que soit le nombre d'appels simultanés.
 */
export async function findOrCreate<T, D>(steps: {
  find: () => Promise<T | null>;
  prepare: () => Promise<D>;
  create: (draft: D) => Promise<T>;
  isConflict: (error: unknown) => boolean;
}): Promise<{ record: T; created: boolean }> {
  const existing = await steps.find();
  if (existing) return { record: existing, created: false };
  const draft = await steps.prepare();
  try {
    return { record: await steps.create(draft), created: true };
  } catch (error) {
    if (!steps.isConflict(error)) throw error;
    const winner = await steps.find();
    if (!winner) throw error;
    return { record: winner, created: false };
  }
}

/** Partage d'une même promesse entre appels simultanés d'un même processus (évite deux appels IA). */
export function singleFlight<T>() {
  const inFlight = new Map<string, Promise<T>>();
  return (key: string, run: () => Promise<T>): Promise<T> => {
    const current = inFlight.get(key);
    if (current) return current;
    const promise = run().finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  };
}

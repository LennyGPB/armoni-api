/**
 * Remplace `cache` de React (fluid-web) : des appels simultanés avec la même clé partagent
 * la même promesse ; rien n'est gardé une fois la promesse réglée (données toujours fraîches).
 */
export function inFlight<A extends string, R>(
  fn: (key: A) => Promise<R>,
): (key: A) => Promise<R> {
  const pending = new Map<A, Promise<R>>();
  return (key) => {
    const running = pending.get(key);
    if (running) return running;
    const promise = fn(key).finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  };
}

/**
 * Limite de débit en mémoire (fenêtre glissante), pour les appels fréquents et bon marché
 * (autocomplétion). Par instance serveur : suffisant contre l'emballement d'un client,
 * pas une protection forte. Les limites qui comptent (dumps) sont comptées en base.
 */
const hits = new Map<string, number[]>();

/** Limite déjà atteinte ? Sans compter cet appel. */
export function tooMany(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  return recent.length >= limit;
}

export function allowRequest(
  key: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  // Ménage occasionnel pour ne pas garder des clés inactives.
  if (hits.size > 5000) {
    for (const [k, times] of hits)
      if (times.every((time) => now - time >= windowMs)) hits.delete(k);
  }
  return true;
}

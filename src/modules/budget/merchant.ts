/** Mots génériques qui ne désignent pas un commerçant. */
const GENERIC = new Set([
  'chez',
  'les',
  'des',
  'une',
  'the',
  'and',
  'courses',
  'resto',
  'restaurant',
  'cafe',
  'achat',
  'paiement',
  'facture',
  'depense',
  'plein',
  'essence',
  'taxi',
  'dejeuner',
  'diner',
  'midi',
  'soir',
  'groceries',
  'lunch',
  'dinner',
  'coffee',
]);

/** Clé de commerçant pour retenir les corrections (« Carrefour City » → « carrefour »). */
export function merchantKey(label: string): string | null {
  const key = label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !GENERIC.has(w))[0];
  return key ?? null;
}

/**
 * Retrouver une habitude à partir de ce que dit l'utilisateur (« médité » → « Méditer 10 min »),
 * sans IA : mots normalisés, racines courtes, recouvrement.
 */

const STOP = new Set([
  'de',
  'du',
  'des',
  'le',
  'la',
  'les',
  'l',
  'un',
  'une',
  'mon',
  'ma',
  'mes',
  'ton',
  'ta',
  'a',
  'à',
  'et',
  'en',
  'au',
  'aux',
  'j',
  'ai',
  'fait',
  'faire',
  'minutes',
  'min',
  'pages',
  'page',
  'the',
  'a',
  'an',
  'my',
  'of',
  'to',
  'did',
  'do',
  'done',
  'i',
  'for',
]);

/** Familles de mots ramenées à une même racine (lire / lecture / lu / read…). */
const SYNONYMS: Record<string, string> = {
  lectu: 'lire',
  lu: 'lire',
  lis: 'lire',
  lisai: 'lire',
  read: 'lire',
  readi: 'lire',
  livre: 'lire',
  book: 'lire',
  entra: 'sport',
  muscu: 'sport',
  salle: 'sport',
  gym: 'sport',
  worko: 'sport',
  couri: 'cours',
  couru: 'cours',
  run: 'cours',
  runni: 'cours',
};

/** Racine grossière : les 5 premières lettres (méditer / médité / méditation → medit), puis synonymes. */
const stem = (word: string) => {
  const root = word.slice(0, 5);
  return SYNONYMS[root] ?? root;
};

export function habitTokens(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP.has(word) && !/^\d+$/.test(word))
    .map(stem);
}

/** Score de 0 à 1 : part des mots de la phrase retrouvés dans le nom de l'habitude (et inversement). */
export function habitScore(said: string, name: string): number {
  const a = new Set(habitTokens(said));
  const b = new Set(habitTokens(name));
  if (a.size === 0 || b.size === 0) return 0;
  const common = [...a].filter((token) => b.has(token)).length;
  if (common === 0) return 0;
  return Math.max(common / a.size, (common / b.size) * 0.9);
}

export type HabitMatch<T> =
  | { kind: 'one'; habit: T }
  | { kind: 'ambiguous'; candidates: T[] }
  | { kind: 'none' };

/** Une habitude claire, plusieurs possibles (à choisir), ou aucune (à créer). */
export function matchHabit<T extends { name: string }>(
  said: string,
  habits: T[],
): HabitMatch<T> {
  const scored = habits
    .map((habit) => ({ habit, score: habitScore(said, habit.name) }))
    .filter((entry) => entry.score >= 0.5)
    .sort((x, y) => y.score - x.score);
  if (scored.length === 0) return { kind: 'none' };
  const [first, second] = scored;
  if (!second || first.score - second.score >= 0.25)
    return { kind: 'one', habit: first.habit };
  return {
    kind: 'ambiguous',
    candidates: scored.slice(0, 4).map((entry) => entry.habit),
  };
}

/** Habitude de lecture (pour cocher l'habitude quand le dump enregistre une lecture). */
export function isReadingHabit(name: string): boolean {
  return habitTokens(name).includes('lire');
}

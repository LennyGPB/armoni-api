/**
 * Correspondance approximative de titres de livres : insensible à la casse, aux accents,
 * à la ponctuation et aux articles ; accepte les titres partiels (« le petit prince » ↔
 * « Le Petit Prince (édition illustrée) »).
 */

const ARTICLES = new Set([
  'le',
  'la',
  'les',
  'l',
  'un',
  'une',
  'des',
  'du',
  'de',
  'd',
  'the',
  'a',
  'an',
]);

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/['’`]/g, ' ')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();
}

/** Mots significatifs, sans articles, pluriel simple retiré (« habits » ≈ « habit »). */
function tokens(title: string): string[] {
  return normalizeTitle(title)
    .split(' ')
    .filter((word) => word && !ARTICLES.has(word))
    .map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word));
}

/**
 * Score de 0 à 1 entre deux titres.
 * 1 : identiques (hors articles) ; 0,9 : l'un est le début de l'autre (titre partiel,
 * « Dune » ↔ « Dune - Tome 1 ») ; sinon part de mots communs.
 */
export function titleScore(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const ja = ta.join(' ');
  const jb = tb.join(' ');
  if (ja === jb) return 1;
  const [short, long] = ja.length <= jb.length ? [ja, jb] : [jb, ja];
  // Titre partiel : au moins 4 caractères, au début de l'autre titre, sur des mots entiers.
  if (short.length >= 4 && `${long} `.startsWith(`${short} `)) return 0.9;
  const setB = new Set(tb);
  const common = ta.filter((word) => setB.has(word)).length;
  return common / Math.max(ta.length, tb.length);
}

export const MATCH_THRESHOLD = 0.6;

/** Meilleur candidat au-dessus du seuil (ou null). */
export function findBestTitleMatch<T>(
  query: string,
  candidates: readonly T[],
  getTitle: (candidate: T) => string,
  threshold = MATCH_THRESHOLD,
): T | null {
  let best: T | null = null;
  let bestScore = threshold;
  for (const candidate of candidates) {
    const score = titleScore(query, getTitle(candidate));
    if (score >= bestScore && (best === null || score > bestScore)) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/** Les auteurs correspondent-ils (nom de famille commun) ? Vrai si l'un des deux est inconnu. */
export function authorMatches(
  wanted: string | null | undefined,
  authors: readonly string[],
): boolean {
  if (!wanted || authors.length === 0) return true;
  const wantedTokens = new Set(tokens(wanted));
  return authors.some((author) =>
    tokens(author).some((word) => wantedTokens.has(word)),
  );
}

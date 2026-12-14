import type { LocalDay } from '../daily/day.js';

import type { BrainDoc, DocKind } from './dataset.js';

/**
 * Recherche par le sens (logique pure, testée). Le modèle traduit la question en plusieurs
 * termes proches (« mon voyage au Japon » → japon, kyoto, tokyo, osaka…) ; ici on cherche
 * chacun, sans accents ni casse, au début des mots, et on classe par pertinence puis récence.
 * Rien à indexer : un élément ajouté est trouvable tout de suite.
 */

export function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Racine grossière : « méditation » / « méditer » → « medit ». */
function stem(word: string): string {
  return word.length > 6 ? word.slice(0, Math.max(5, word.length - 3)) : word;
}

/** Score d'un texte pour une liste de termes (0 = aucun). Un terme du titre compte double. */
export function scoreDoc(
  doc: Pick<BrainDoc, 'title' | 'text'>,
  terms: string[],
): number {
  const title = ` ${normalize(doc.title)} `;
  const body = ` ${normalize(doc.text)} `;
  let score = 0;
  for (const raw of terms) {
    const term = normalize(raw);
    if (term.length < 2) continue;
    // Expression de plusieurs mots : telle quelle ; un mot : au début d'un mot, ou sa racine.
    const needles = term.includes(' ')
      ? [` ${term}`]
      : [` ${term}`, ` ${stem(term)}`];
    const inTitle = needles.some((needle) => title.includes(needle));
    const inBody = needles.some((needle) => body.includes(needle));
    if (inTitle) score += 2;
    else if (inBody) score += 1;
  }
  return score;
}

export type SearchOptions = {
  kinds?: readonly DocKind[];
  from?: LocalDay | null;
  to?: LocalDay | null;
  limit?: number;
};

export function searchDocs(
  docs: BrainDoc[],
  terms: string[],
  options: SearchOptions = {},
) {
  const { kinds, from, to, limit = 8 } = options;
  return docs
    .filter((doc) => !kinds || kinds.length === 0 || kinds.includes(doc.kind))
    .filter(
      (doc) =>
        (!from || (doc.day !== null && doc.day >= from)) &&
        (!to || (doc.day !== null && doc.day <= to)),
    )
    .map((doc) => ({ doc, score: scoreDoc(doc, terms) }))
    .filter((hit) => hit.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || (b.doc.day ?? '').localeCompare(a.doc.day ?? ''),
    )
    .slice(0, limit)
    .map((hit) => hit.doc);
}

/** Derniers éléments d'un type (sans termes : « mes dernières notes »). */
export function latestDocs(docs: BrainDoc[], options: SearchOptions = {}) {
  const { kinds, from, to, limit = 8 } = options;
  return docs
    .filter((doc) => !kinds || kinds.length === 0 || kinds.includes(doc.kind))
    .filter(
      (doc) =>
        (!from || (doc.day !== null && doc.day >= from)) &&
        (!to || (doc.day !== null && doc.day <= to)),
    )
    .sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''))
    .slice(0, limit);
}

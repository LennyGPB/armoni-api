import type { BrainSource } from './tools.js';

/**
 * Mise en forme d'une réponse (logique pure, testée) : les renvois [s2] sont retirés du texte
 * et deviennent la liste des sources ; on vérifie que chaque nombre vient des outils.
 */

const REF = /\s?\[(s\d+(?:\s*,\s*s\d+)*)\]/g;

export function citedRefs(text: string): string[] {
  const refs = new Set<string>();
  for (const match of text.matchAll(REF))
    for (const ref of match[1].split(/\s*,\s*/)) refs.add(ref);
  return [...refs];
}

export function stripRefs(text: string): string {
  return text
    .replace(REF, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .trim();
}

/** Pendant le flux : renvois complets retirés, renvoi en cours d'écriture masqué. */
export function displayText(partial: string): string {
  return stripRefs(partial).replace(/\s?\[s?\d*(?:\s*,\s*s?\d*)*$/, '');
}

/** Sources montrées : celles citées ; sans citation, celles des outils s'il y en a peu. */
export function pickSources(all: BrainSource[], text: string): BrainSource[] {
  const cited = citedRefs(text);
  if (cited.length > 0)
    return all.filter((source) => cited.includes(source.ref));
  return all.length <= 4 ? all : [];
}

const NUMBER = /\d+(?:[.,]\d+)?/g;

/** Dates écrites en clair (« 4 décembre », « December 4 ») : le jour n'est pas un chiffre à vérifier. */
const MONTHS =
  'janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december';
const DATE_WORDS = new RegExp(
  `\\b\\d{1,2}(?:er)?\\s+(?:${MONTHS})|\\b(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`,
  'gi',
);

function numbersIn(value: string): number[] {
  return (value.match(NUMBER) ?? []).map((n) => Number(n.replace(',', '.')));
}

/**
 * Nombres de la réponse absents des résultats d'outils et de la question (hors renvois).
 * « 42,50 » = « 42.50 » = « 42.5 ». Les petits nombres de 0 à 10 sont tolérés s'ils comptent
 * des éléments listés (« 3 notes »).
 */
export function unknownNumbers(
  answer: string,
  toolOutputs: unknown[],
  question: string,
  listedCount = 0,
): number[] {
  const allowed = new Set<number>();
  for (const output of toolOutputs)
    for (const n of numbersIn(JSON.stringify(output) ?? '')) allowed.add(n);
  for (const n of numbersIn(question)) allowed.add(n);
  for (let n = 0; n <= listedCount; n += 1) allowed.add(n);
  const has = (n: number) =>
    [...allowed].some((value) => Math.abs(value - n) < 0.005);
  return numbersIn(stripRefs(answer).replace(DATE_WORDS, ' ')).filter(
    (n) => !has(n),
  );
}

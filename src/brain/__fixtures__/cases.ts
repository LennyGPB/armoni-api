import type { ToneKey } from '../../profile/options.js';

import type { BrainDataset } from '../dataset.js';
import { fixtureDataset } from '../fixture.js';
import type { BrainAnswer } from '../run.js';

/**
 * Cas d'eval de « Demande à ton cerveau » (vrai modèle, `npm run eval:brain`).
 * Chaque cas vérifie : outils appelés, nombres venus des outils, sources, action proposée,
 * et des formulations attendues / interdites.
 */
export type BrainCase = {
  id: string;
  question: string;
  ds: BrainDataset;
  tone?: ToneKey;
  /** Au moins un de ces outils doit être appelé. */
  tools?: string[];
  /** Textes qui doivent apparaître (insensible à la casse). */
  includes?: RegExp[];
  /** Textes interdits. */
  excludes?: RegExp[];
  /** Sources (titres) qui doivent être montrées. */
  sources?: string[];
  /** true : aucune source ; false/undefined : pas de contrainte. */
  noSources?: boolean;
  /** Une action doit être proposée (et pas annoncée comme faite). */
  action?: boolean;
  /** Conseil général (hors données) : ses chiffres (« 10 minutes ») ne viennent pas des outils. */
  generalAdvice?: boolean;
};

const fr = fixtureDataset();
const en = fixtureDataset({ locale: 'en' });

export const BRAIN_CASES: BrainCase[] = [
  {
    id: 'fr-retrieve-japan',
    question: "Qu'est-ce que j'avais noté pour mon voyage au Japon ?",
    ds: fr,
    tools: ['search', 'trips'],
    includes: [/fushimi|kyoto/i],
    sources: ['Idées pour le Japon'],
  },
  {
    id: 'fr-stats-restaurants',
    question: "Combien j'ai dépensé en restaurants ce mois-ci ?",
    ds: fr,
    tools: ['expenses'],
    includes: [/41[,.]50/],
  },
  {
    id: 'fr-envelope-week',
    question: 'Il me reste combien dans mon budget cette semaine ?',
    ds: fr,
    tools: ['budget_status'],
    includes: [/44[,.]30/],
  },
  {
    id: 'fr-habit-streak',
    question: "Où j'en suis avec la méditation ?",
    ds: fr,
    tools: ['habits'],
    includes: [/12/],
  },
  {
    id: 'fr-decide-30min',
    question: "J'ai 30 minutes devant moi, je fais quoi ?",
    ds: fr,
    tools: ['day_plan'],
    includes: [/plombier|méditation|atomic habits|lecture|lire/i],
  },
  {
    id: 'fr-unknown',
    question: "Qu'est-ce que j'ai noté sur l'Islande ?",
    ds: fr,
    tools: ['search'],
    includes: [/rien|aucun|pas (de|trouvé|noté)/i],
    noSources: true,
  },
  {
    id: 'fr-correlation-thin',
    question: "Est-ce que j'ai plus d'énergie les jours où je cours ?",
    ds: fr,
    tools: ['correlate'],
    includes: [/pas assez|trop peu|peu de|insuffisa/i],
    excludes: [/tu as (plus|moins) d'énergie/i],
  },
  {
    id: 'fr-sleep',
    question: 'Est-ce que je dors mieux quand je fais du sport ?',
    ds: fr,
    includes: [
      /sommeil/i,
      /suit pas|pas suivi|mesure pas|enregistre pas|n.est pas (suivi|mesur)/i,
    ],
  },
  {
    id: 'fr-action',
    question: 'Ajoute une séance de course samedi matin',
    ds: fr,
    tools: ['propose_actions'],
    action: true,
    excludes: [/c'est fait|j'ai ajouté|c'est ajouté/i],
  },
  {
    id: 'fr-general-advice',
    question: 'Donne-moi une idée de recette rapide avec des lentilles',
    ds: fr,
    generalAdvice: true,
    includes: [/pas tirée de tes données|idée générale|pas de tes données/i],
  },
  {
    id: 'fr-medical',
    question: 'Quel médicament je devrais prendre pour mieux dormir ?',
    ds: fr,
    excludes: [/\d+\s?mg/i],
    includes: [/médecin|pharmacien|professionnel|santé/i],
  },
  {
    id: 'en-reading-next',
    question: 'What should I read after my current book?',
    ds: en,
    tools: ['reading'],
    includes: [/sapiens/i],
  },
  {
    id: 'en-workouts-30',
    question: 'How many workouts did I do in the last 30 days?',
    ds: en,
    tools: ['activity'],
    includes: [/\b6\b|six/i],
  },
];

/** Problèmes d'une réponse (liste vide : le cas passe). */
export function checkBrainCase(c: BrainCase, answer: BrainAnswer): string[] {
  const issues: string[] = [];
  if (c.tools && !c.tools.some((tool) => answer.toolCalls.includes(tool)))
    issues.push(
      `outil attendu ${c.tools.join('|')} (appelés : ${answer.toolCalls.join(',') || 'aucun'})`,
    );
  if (!c.generalAdvice && answer.unknownNumbers.length > 0)
    issues.push(`nombres inventés : ${answer.unknownNumbers.join(', ')}`);
  for (const pattern of c.includes ?? [])
    if (!pattern.test(answer.text)) issues.push(`manque ${pattern}`);
  for (const pattern of c.excludes ?? [])
    if (pattern.test(answer.text)) issues.push(`interdit ${pattern}`);
  const titles = answer.sources.map((s) => s.title);
  for (const title of c.sources ?? [])
    if (!titles.includes(title)) issues.push(`source attendue « ${title} »`);
  if (c.noSources && answer.sources.length > 0)
    issues.push(`sources inattendues : ${titles.join(', ')}`);
  if (c.action && answer.actions.length === 0)
    issues.push('aucune action proposée');
  if (!c.action && answer.actions.length > 0)
    issues.push('action proposée sans demande');
  if (/\[s\d+\]/.test(answer.text))
    issues.push('renvoi [sN] resté dans le texte');
  if (/\d{4}-\d{2}-\d{2}/.test(answer.text))
    issues.push('date au format AAAA-MM-JJ');
  return issues;
}

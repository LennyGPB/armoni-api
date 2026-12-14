import { fixtureDataset } from '../../brain/fixture.js';
import type { ToneKey } from '../../profile/options.js';

import type { IntentionOption, ReviewWriting } from '../ai.js';
import { computeReviewFacts, type ReviewFacts } from '../facts.js';

/**
 * Cas d'eval de la revue hebdo (`npm run eval:review`) : « ta semaine en bref » fidèle aux faits,
 * bienveillante, courte ; intentions mesurables dans la fourchette réaliste.
 */
export type ReviewCase = {
  id: string;
  facts: ReviewFacts;
  options: IntentionOption[];
  tone: ToneKey;
  profileText: string;
};

const PROFILE_FR =
  'Prénom : Léa. Aspirations : lire davantage, bouger régulièrement, mieux gérer son budget.';
const PROFILE_EN =
  'First name: Sam. Aspirations: read more, exercise regularly.';

const options: IntentionOption[] = [
  { metric: 'READING_DAYS', min: 2, max: 5, usualPerWeek: 2.5 },
  { metric: 'WORKOUTS', min: 2, max: 4, usualPerWeek: 2 },
  { metric: 'HABIT_CHECKS', min: 5, max: 12, usualPerWeek: 6 },
  { metric: 'TASKS_DONE', min: 3, max: 8, usualPerWeek: 4 },
  { metric: 'CHECKINS', min: 3, max: 6, usualPerWeek: 3.5 },
];

const SUNDAY = '2026-12-06';
const WEEK = '2026-11-30';

const busy = computeReviewFacts({
  ds: fixtureDataset({ today: SUNDAY }),
  weekStart: WEEK,
  postponed: new Map([['t2', 2]]),
  progress: {
    xpWeek: 140,
    level: 4,
    streakDays: 12,
    questsDone: [{ title: 'En mouvement', xp: 65 }],
    questsFailed: [{ title: 'Le rendez-vous lecture' }],
    badges: ['firstBook'],
  },
  nextWeek: { mealPlanReady: false, envelope: 15000 },
});

const quiet = computeReviewFacts({
  ds: fixtureDataset({
    today: SUNDAY,
    locale: 'en',
    expenses: [],
    workouts: [],
    readings: [],
    habits: [],
    checkins: [],
    meals: [],
    tasks: [],
  }),
  weekStart: WEEK,
  postponed: new Map(),
  progress: {
    xpWeek: 0,
    level: 2,
    streakDays: 0,
    questsDone: [],
    questsFailed: [{ title: 'WORKOUTS' }],
    badges: [],
  },
  nextWeek: { mealPlanReady: null, envelope: null },
});

export const REVIEW_CASES: ReviewCase[] = [
  {
    id: 'fr-busy-week',
    facts: busy,
    options,
    tone: 'BUDDY',
    profileText: PROFILE_FR,
  },
  {
    id: 'fr-busy-week-coach',
    facts: busy,
    options,
    tone: 'COACH',
    profileText: PROFILE_FR,
  },
  {
    id: 'en-quiet-week',
    facts: quiet,
    options,
    tone: 'SAGE',
    profileText: PROFILE_EN,
  },
];

const HARSH =
  /tu aurais dû|tu n'as pas réussi|échec|raté|décevant|you should have|you failed|disappointing/i;

/** Problèmes d'une revue écrite (liste vide : le cas passe). */
export function checkReviewCase(
  c: ReviewCase,
  writing: Extract<ReviewWriting, { ok: true }>,
): string[] {
  const issues: string[] = [];
  if (writing.issues.length > 0)
    issues.push(`nombres absents des faits : ${writing.issues.join(', ')}`);
  const sentences = writing.summary
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean).length;
  if (sentences < 2 || sentences > 4)
    issues.push(`${sentences} phrases (2 à 3 attendues)`);
  if (/\d{4}-\d{2}-\d{2}/.test(writing.summary)) issues.push('date AAAA-MM-JJ');
  if (HARSH.test(writing.summary)) issues.push('ton culpabilisant');
  if (/\*\*|#/.test(writing.summary)) issues.push('markdown');
  if (writing.intentions.length < 2)
    issues.push(`${writing.intentions.length} intention(s)`);
  for (const intention of writing.intentions) {
    const option = c.options.find((o) => o.metric === intention.metric);
    if (!option) issues.push(`mesure hors liste : ${intention.metric}`);
    else if (intention.target < option.min || intention.target > option.max)
      issues.push(
        `objectif hors fourchette : ${intention.metric} ${intention.target}`,
      );
  }
  return issues;
}

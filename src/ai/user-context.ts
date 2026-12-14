import { readRhythm, type ToneKey } from '../profile/options.js';
import {
  MODULE_KEYS,
  MODULES,
  readBooks,
  readRoutinesSettings,
  savingsGoalSchema,
  type ModuleKey,
  type ModuleQuestion,
} from '../modules/registry.js';
import { stripHighlights } from './ai.js';
import { EN_LABELS } from './labels-en.js';

/**
 * Contexte utilisateur envoyé à l'IA (fonction pure, miroir de fluid-web/src/lib/ai/context-format.ts).
 * Rédigé en anglais : stable et compact, quelle que soit la langue d'affichage.
 */

export type UserContextData = {
  aiSummary: string | null;
  identityTags: string[];
  identity: string | null;
  aspirations: string[];
  interests: string[];
  rhythm: unknown;
  tone: ToneKey;
  modules: { key: ModuleKey; enabled: boolean; settings: unknown }[];
};

type Dict = Record<string, string | undefined>;

/** Libellé d'une option connue, sinon le texte libre tel quel. */
const label = (dict: Dict, value: string) => dict[value] ?? value;

type QuestionLabels = { short?: string; options?: Dict };

function questionLabels(key: ModuleKey, id: string): QuestionLabels {
  const questions = EN_LABELS.registry[key].questions as Record<
    string,
    QuestionLabels | undefined
  >;
  return questions[id] ?? {};
}

function formatAnswer(
  key: ModuleKey,
  question: ModuleQuestion,
  value: unknown,
): string | null {
  const options = questionLabels(key, question.id).options ?? {};
  switch (question.kind) {
    case 'single':
      return typeof value === 'string' && value ? label(options, value) : null;
    case 'multi': {
      const values =
        typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
      return values.length
        ? values.map((v) => label(options, String(v))).join(', ')
        : null;
    }
    case 'text':
      return typeof value === 'string' && value.trim() ? value.trim() : null;
    case 'number':
      return typeof value === 'number' ? String(value) : null;
    case 'books': {
      const books = readBooks(value);
      return books.length
        ? books
            .map((b) => (b.author ? `${b.title} by ${b.author}` : b.title))
            .join('; ')
        : null;
    }
    case 'goal': {
      const goal = savingsGoalSchema.safeParse(value);
      if (!goal.success || !goal.data.name) return null;
      const parts = [goal.data.name];
      if (goal.data.amount) parts.push(String(goal.data.amount));
      if (goal.data.deadline) parts.push(`by ${goal.data.deadline}`);
      return parts.join(', ');
    }
  }
}

function describeModule(key: ModuleKey, settings: unknown): string {
  const name = EN_LABELS.registry[key].name;
  const answers = (
    typeof settings === 'object' && settings !== null ? settings : {}
  ) as Record<string, unknown>;
  const details: string[] = [];
  for (const question of MODULES[key].onboardingQuestions) {
    const formatted = formatAnswer(key, question, answers[question.id]);
    if (!formatted) continue;
    details.push(
      `${questionLabels(key, question.id).short ?? question.id}: ${formatted}`,
    );
  }
  if (key === 'ROUTINES') {
    const habits = readRoutinesSettings(settings).habits.map((h) => h.name);
    if (habits.length) details.push(`habits they keep: ${habits.join(', ')}`);
  }
  return details.length ? `${name} (${details.join('; ')})` : name;
}

export function formatUserContext(data: UserContextData): {
  profileText: string;
  enabledModules: ModuleKey[];
} {
  const enabled = MODULE_KEYS.filter((key) =>
    data.modules.some((module) => module.key === key && module.enabled),
  );
  const settingsOf = (key: ModuleKey) =>
    data.modules.find((m) => m.key === key)?.settings;

  const lines: string[] = [];
  if (data.aiSummary)
    lines.push(`- Portrait: ${stripHighlights(data.aiSummary)}`);
  const identity = [
    ...data.identityTags.map((tag) => label(EN_LABELS.identity as Dict, tag)),
    ...(data.identity ? [`"${data.identity}"`] : []),
  ];
  if (identity.length) lines.push(`- Who they are: ${identity.join(', ')}`);
  if (data.aspirations.length) {
    lines.push(
      `- Wants to become: ${data.aspirations.map((a) => label(EN_LABELS.aspirations as Dict, a)).join('; ')}`,
    );
  }
  if (data.interests.length) {
    lines.push(
      `- Interests: ${data.interests.map((i) => label(EN_LABELS.interests as Dict, i)).join(', ')}`,
    );
  }
  const rhythm = readRhythm(data.rhythm);
  const rhythmParts = [
    rhythm.chronotype ? EN_LABELS.chronotype[rhythm.chronotype] : null,
    rhythm.dailyTime
      ? `${EN_LABELS.dailyTime[rhythm.dailyTime]} a day for themselves`
      : null,
  ].filter(Boolean);
  if (rhythmParts.length) lines.push(`- Rhythm: ${rhythmParts.join('; ')}`);
  lines.push(`- Preferred tone: ${EN_LABELS.tone[data.tone].name}`);
  lines.push(
    `- Active modules: ${enabled.length ? enabled.map((key) => describeModule(key, settingsOf(key))).join('; ') : 'none'}`,
  );
  const inactive = MODULE_KEYS.filter((key) => !enabled.includes(key));
  if (inactive.length) {
    lines.push(
      `- Inactive modules: ${inactive.map((key) => EN_LABELS.registry[key].name).join(', ')}`,
    );
  }
  return { profileText: lines.join('\n'), enabledModules: enabled };
}

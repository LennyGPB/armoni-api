import { generateText, Output } from 'ai';
import { z } from 'zod';

import { recordAiCall } from '../ai/calls.js';
import { aiModel } from '../ai/ai.js';
import { env } from '../config/env.js';
import { getUserContext } from '../ai/context.js';
import { classifyAiError } from '../ai/ai.js';
import { summarizeUsage } from '../ai/ai.js';

import { TITLE_TIERS } from './level.js';
import type { QuestMetric } from './quests.js';

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;

export type QuestOption = {
  metric: QuestMetric;
  min: number;
  max: number;
  usualPerWeek: number;
};

export type QuestDraft = {
  metric: QuestMetric;
  target: number;
  title: string;
  category: string | null;
};

const METRIC_HELP: Record<QuestMetric, string> = {
  READING_DAYS: 'number of distinct days with a reading session',
  WORKOUTS: 'number of workouts',
  HABIT_CHECKS: 'number of habit check-offs (all habits)',
  MEALS_COOKED: 'number of planned meals cooked',
  TASKS_DONE: 'number of tasks done',
  CHECKINS: 'number of evening check-ins',
  ACTIVE_DAYS: 'number of days with at least one useful action',
  NO_SPEND_WEEKEND:
    'zero expense this weekend (optionally in one category: food = restaurants & cafés, leisure = outings, shopping)',
  CALM_DAYS: 'days with a moment for their mind (mood, gratitude or breathing)',
  NIGHTS: 'nights of sleep noted',
};

/**
 * 3 quêtes de la semaine, choisies parmi les mesures disponibles. L'objectif proposé est
 * ensuite ramené dans la fourchette réaliste par l'appelant. `null` si l'IA échoue.
 */
export async function generateQuestDrafts(
  userId: string,
  options: QuestOption[],
): Promise<QuestDraft[] | null> {
  const context = await getUserContext(userId);
  const started = performance.now();
  const metrics = options.map((option) => option.metric) as [
    QuestMetric,
    ...QuestMetric[],
  ];
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: `You create 3 weekly challenges ("quests") for a user of FLUID, a "second brain" app.
Pick 3 DIFFERENT metrics from the list. Each target must stay inside its allowed range (realistic given what the user usually does). Prefer metrics tied to the user's aspirations.
Write each title in ${LANGUAGE[context.locale]}: short (max 6 words), motivating, never guilt-tripping, no emoji. The title must not contain any number (the app shows the target).`,
      prompt: `User profile:\n${context.profileText}\n\nAvailable metrics:\n${options
        .map(
          (o) =>
            `- ${o.metric}: ${METRIC_HELP[o.metric]}. Usually ${o.usualPerWeek.toFixed(1)} per week. Allowed target: ${o.min} to ${o.max}.`,
        )
        .join('\n')}`,
      output: Output.object({
        schema: z.object({
          quests: z.array(
            z.object({
              metric: z.enum(metrics),
              target: z.number(),
              title: z.string(),
              category: z
                .enum(['food', 'leisure', 'shopping'])
                .nullable()
                .describe('NO_SPEND_WEEKEND only, else null.'),
            }),
          ),
        }),
      }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 600,
      maxRetries: 1,
      timeout: 30_000,
    });
    await recordAiCall({
      userId,
      kind: 'PROGRESS',
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
    });
    const seen = new Set<QuestMetric>();
    return result.output.quests
      .filter((quest) => {
        if (seen.has(quest.metric)) return false;
        seen.add(quest.metric);
        return true;
      })
      .slice(0, 3)
      .map((quest) => ({
        metric: quest.metric,
        target: quest.target,
        // Pas de chiffre dans le titre : l'objectif affiché est celui de l'app.
        title: quest.title
          .replace(/\d+/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60),
        category: quest.metric === 'NO_SPEND_WEEKEND' ? quest.category : null,
      }))
      .filter((quest) => quest.title.length > 0);
  } catch (error) {
    await recordAiCall({
      userId,
      kind: 'PROGRESS',
      error: classifyAiError(error),
    });
    return null;
  }
}

/**
 * Un titre par palier (TITLE_TIERS), une progression vers « qui l'utilisateur veut devenir ».
 * `keep` : titres déjà obtenus (ils ne changent pas) ; seuls les paliers à venir sont écrits.
 */
export async function generateTitles(
  userId: string,
  keep: { level: number; title: string }[],
): Promise<{ level: number; title: string }[] | null> {
  const context = await getUserContext(userId);
  const tiers = TITLE_TIERS.filter(
    (tier) => !keep.some((t) => t.level === tier),
  );
  if (tiers.length === 0) return keep;
  const started = performance.now();
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: `You write level titles for a user of FLUID, a "second brain" app with levels 1 to 99.
Each title marks a step on the way to who the user wants to become (their aspirations): it starts humble and grows into mastery. 1 to 3 words, in ${LANGUAGE[context.locale]}, noble but not grandiose, no emoji, no numbers, never gendered in French when avoidable (prefer nouns like "Esprit", "Maître de soi" is fine).
Examples of a progression: "Éveillé" → "Apprenti discipliné" → "Trader serein" → "Maître de soi".`,
      prompt: `User profile:\n${context.profileText}\n\n${
        keep.length > 0
          ? `Titles already earned (keep the same spirit, do not repeat): ${keep.map((t) => `level ${t.level}: ${t.title}`).join('; ')}\n\n`
          : ''
      }Write one title for each of these levels, in this order: ${tiers.join(', ')}.`,
      output: Output.object({
        schema: z.object({
          titles: z.array(z.object({ level: z.number(), title: z.string() })),
        }),
      }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 700,
      maxRetries: 1,
      timeout: 30_000,
    });
    await recordAiCall({
      userId,
      kind: 'PROGRESS',
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
    });
    const written = new Map(
      result.output.titles.map((t) => [
        Math.round(t.level),
        t.title.replace(/\d+/g, '').trim().slice(0, 40),
      ]),
    );
    const fresh = tiers.map((level) => ({
      level,
      title: written.get(level) ?? '',
    }));
    if (fresh.some((t) => t.title.length === 0)) return null;
    return [...keep, ...fresh].sort((a, b) => a.level - b.level);
  } catch (error) {
    await recordAiCall({
      userId,
      kind: 'PROGRESS',
      error: classifyAiError(error),
    });
    return null;
  }
}

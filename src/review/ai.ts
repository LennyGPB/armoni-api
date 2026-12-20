import { generateText, Output } from 'ai';
import { z } from 'zod';

import { aiModel } from '../ai/ai.js';
import { env } from '../config/env.js';
import { classifyAiError, type AiError } from '../ai/ai.js';
import { summarizeUsage, type AiUsage } from '../ai/ai.js';
import { unknownNumbers } from '../brain/answer.js';
import { toneText } from '../brain/prompt.js';
import type { ToneKey } from '../profile/options.js';
import type { QuestMetric } from '../progress/quests.js';

import { CATEGORY_LABELS } from '../common/category-labels.js';

import { modelFacts, type ReviewFacts } from './facts.js';

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;

export type IntentionOption = {
  metric: QuestMetric;
  min: number;
  max: number;
  usualPerWeek: number;
};
export type IntentionDraft = {
  metric: QuestMetric;
  target: number;
  title: string;
};

const METRIC_HELP: Record<QuestMetric, string> = {
  READING_DAYS: 'days with a reading session',
  WORKOUTS: 'workouts',
  HABIT_CHECKS: 'habit check-offs (all habits)',
  MEALS_COOKED: 'planned meals cooked',
  TASKS_DONE: 'tasks done',
  CHECKINS: 'evening check-ins',
  ACTIVE_DAYS: 'days with at least one useful action',
  NO_SPEND_WEEKEND: 'a weekend without spending',
  CALM_DAYS: 'days with a moment for their mind (mood, gratitude or breathing)',
  NIGHTS: 'nights of sleep noted',
};

export const REVIEW_RULES = `You write the weekly review of FLUID, a "second brain" app. You get facts computed by the app about the week that just ended.

1. "summary": "your week in brief", 2 or 3 short sentences.
- Use ONLY the facts. Every number must be copied exactly from the facts (amounts with the currency). Never compute a new number (no difference, sum, percentage).
- Kind and honest: start with what went well, then at most one gentle point. Never guilt-trip, never judge. If the week was quiet, say it simply and kindly.
- Write amounts the natural way for the language (French: "30,00 €"; English: "€30.00"). No dates in YYYY-MM-DD format. No emoji, no markdown, no headings.
- Never guess the user's gender: in French, avoid gendered adjectives about the user.

2. "intentions": 2 or 3 suggestions for next week, each one a measurable metric from the list, with a target inside its allowed range. Tie them to the week (what slipped, what is going well) and to the user's aspirations. Title: max 6 words, motivating, no emoji, and no quantity at all, not even written as a word ("deux", "three"): the app shows the target.`;

export type ReviewWriting =
  | {
      ok: true;
      summary: string;
      intentions: IntentionDraft[];
      usage: AiUsage;
      issues: number[];
    }
  | { ok: false; error: AiError };

/**
 * « Ta semaine en bref » + intentions proposées. Le texte est vérifié : un nombre absent des
 * faits → `issues` (l'appelant affiche alors le résumé calculé par l'app).
 */
export async function writeReview(input: {
  facts: ReviewFacts;
  options: IntentionOption[];
  tone: ToneKey;
  profileText: string;
}): Promise<ReviewWriting> {
  const { facts, options } = input;
  const started = performance.now();
  const data = modelFacts(facts);
  // Catégorie lisible (« Restos et cafés »), pas la clé interne.
  if (data.highlights.topSpendingCategory)
    data.highlights.topSpendingCategory.category =
      CATEGORY_LABELS[facts.locale][
        data.highlights.topSpendingCategory.category
      ] ?? data.highlights.topSpendingCategory.category;
  const metrics = (
    options.length > 0 ? options.map((o) => o.metric) : ['TASKS_DONE']
  ) as [QuestMetric, ...QuestMetric[]];
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: [
        {
          role: 'system',
          content: REVIEW_RULES,
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } },
          },
        },
        {
          role: 'system',
          content: `Write in ${LANGUAGE[facts.locale]}, in this tone: ${toneText(input.tone)}.`,
        },
      ],
      prompt: `User profile (context only):\n${input.profileText}\n\nFacts of the week:\n${JSON.stringify(
        data,
      )}\n\nAvailable metrics for next week's intentions:\n${options
        .map(
          (o) =>
            `- ${o.metric}: ${METRIC_HELP[o.metric]}. Usually ${o.usualPerWeek.toFixed(1)} per week. Allowed target: ${o.min} to ${o.max}.`,
        )
        .join('\n')}`,
      output: Output.object({
        schema: z.object({
          summary: z.string(),
          intentions: z.array(
            z.object({
              metric: z.enum(metrics),
              target: z.number(),
              title: z.string(),
            }),
          ),
        }),
      }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 700,
      maxRetries: 1,
      timeout: 30_000,
    });
    const usage = summarizeUsage(
      result.response.modelId || env().AI_MODEL,
      result.totalUsage,
      performance.now() - started,
    );
    const summary = result.output.summary.replace(/\s+/g, ' ').trim();
    const seen = new Set<QuestMetric>();
    const intentions = result.output.intentions
      .filter((i) => options.some((o) => o.metric === i.metric))
      .filter((i) => (seen.has(i.metric) ? false : (seen.add(i.metric), true)))
      .map((i) => ({
        metric: i.metric,
        target: i.target,
        title: i.title
          .replace(/\d+/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60),
      }))
      .filter((i) => i.title.length > 0)
      .slice(0, 3);
    return {
      ok: true,
      summary,
      intentions,
      usage,
      issues: unknownNumbers(summary, [data], ''),
    };
  } catch (error) {
    return { ok: false, error: classifyAiError(error) };
  }
}

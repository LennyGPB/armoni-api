import { generateText, Output } from 'ai';
import { z } from 'zod';

import { recordAiCall } from '../../../ai/calls.js';
import { aiModel } from '../../../ai/ai.js';
import { env } from '../../../config/env.js';
import { getUserContext } from '../../../ai/context.js';
import { classifyAiError } from '../../../ai/ai.js';
import { summarizeUsage } from '../../../ai/ai.js';
import { prisma } from '../../../prisma/client.js';

import type { HabitInput } from '../service.js';

/** Une habitude proposée par l'IA (l'utilisateur l'ajoute d'un tap). */
export type HabitIdea = HabitInput;

const ideaSchema = z.object({
  name: z
    .string()
    .describe('Short habit, verb + object: "Méditer", "Marcher 20 min".'),
  frequency: z.enum(['DAILY', 'WEEKLY']),
  timesPerWeek: z.number().nullable().describe('For WEEKLY only (2 to 5).'),
  moment: z.enum(['MORNING', 'AFTERNOON', 'EVENING']).nullable(),
  minutes: z
    .number()
    .nullable()
    .describe('Small target duration (5 to 30), or null.'),
  aspiration: z
    .string()
    .nullable()
    .describe(
      "The user's aspiration it serves, quoted exactly from the profile.",
    ),
});

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;

/**
 * 3 habitudes faciles, liées à « qui l'utilisateur veut devenir » (aspirations du profil),
 * sans doublon avec ses habitudes actuelles. Coût suivi dans `AiCall`.
 */
export async function generateHabitIdeas(userId: string): Promise<HabitIdea[]> {
  const [context, existing] = await Promise.all([
    getUserContext(userId),
    prisma.habit.findMany({ where: { userId }, select: { name: true } }),
  ]);
  const started = performance.now();
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: `You suggest 3 small, realistic habits for a user of FLUID, a "second brain" app.
Each habit helps them become who they want to become (their aspirations), is easy to start (small, concrete), and fits their rhythm.
Write names in ${LANGUAGE[context.locale]}, short (max 5 words), as a verb + object. No duplicates of existing habits. No medical or financial advice.`,
      prompt: `User profile:\n${context.profileText}\n\nExisting habits: ${existing.map((h) => h.name).join('; ') || 'none'}`,
      output: Output.object({
        schema: z.object({ habits: z.array(ideaSchema) }),
      }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 800,
      maxRetries: 1,
      timeout: 30_000,
    });
    await recordAiCall({
      userId,
      kind: 'ROUTINES_SUGGEST',
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
    });
    const taken = new Set(existing.map((h) => h.name.toLowerCase()));
    return result.output.habits
      .filter((idea) => !taken.has(idea.name.trim().toLowerCase()))
      .slice(0, 3)
      .map((idea) => ({
        name: idea.name.trim().slice(0, 80),
        frequency: idea.frequency,
        timesPerWeek:
          idea.frequency === 'WEEKLY'
            ? Math.min(6, Math.max(1, Math.round(idea.timesPerWeek ?? 3)))
            : null,
        weekdays: [],
        moment: idea.moment,
        targetMinutes:
          idea.minutes && idea.minutes > 0
            ? Math.min(240, Math.round(idea.minutes))
            : null,
        aspiration: idea.aspiration?.trim().slice(0, 80) || null,
      }));
  } catch (error) {
    await recordAiCall({
      userId,
      kind: 'ROUTINES_SUGGEST',
      error: classifyAiError(error),
    });
    return [];
  }
}

import { z } from 'zod';

import { MOOD_TAGS } from '../mood.js';

/** Outils du dump du module Mental. */
export const MENTAL_TOOL_NAMES = ['logMood', 'addGratitude'] as const;
export type MentalToolName = (typeof MENTAL_TOOL_NAMES)[number];

export const mentalToolInputSchemas = {
  logMood: z.object({
    mood: z
      .number()
      .describe(
        'How the user feels: 1 very hard, 2 low, 3 so-so, 4 good, 5 great.',
      ),
    tags: z
      .array(z.enum(MOOD_TAGS))
      .nullish()
      .describe('What it is linked to, only if said.'),
    note: z
      .string()
      .nullish()
      .describe("Why, in the user's words, short. Null if not said."),
  }),
  addGratitude: z.object({
    text: z
      .string()
      .describe("One thing the user is grateful for, in the user's words."),
  }),
};

export const MENTAL_TOOL_DESCRIPTIONS: Record<MentalToolName, string> = {
  logMood:
    'How the user feels TODAY, said as a feeling ("grosse journée, je suis à plat", "je me sens super bien", "un peu stressé par le boulot"). Once per message. Never for tiredness after a bad night only (logSleep).',
  addGratitude:
    'Something good the user is thankful for ("merci pour le café avec Léa", "content d\'avoir vu la mer"). One call per thing.',
};

export const mentalArgsSchemas = {
  logMood: z.object({
    mood: z.number().int().min(1).max(5),
    tags: z.array(z.enum(MOOD_TAGS)).max(MOOD_TAGS.length),
    note: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .transform((value) => value || null),
  }),
  addGratitude: z.object({ text: z.string().trim().min(1).max(280) }),
} as const;

export function normalizeMentalCall(
  tool: MentalToolName,
  input: unknown,
): { tool: MentalToolName; args: Record<string, unknown> } | null {
  if (tool === 'logMood') {
    const parsed = mentalToolInputSchemas.logMood.safeParse(input);
    if (!parsed.success) return null;
    return {
      tool,
      args: {
        mood: Math.min(5, Math.max(1, Math.round(parsed.data.mood))),
        tags: [...new Set(parsed.data.tags ?? [])],
        note: parsed.data.note ?? null,
      },
    };
  }
  const parsed = mentalToolInputSchemas.addGratitude.safeParse(input);
  return parsed.success ? { tool, args: { text: parsed.data.text } } : null;
}

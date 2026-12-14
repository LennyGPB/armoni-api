import { z } from 'zod';

import { MODULE_KEYS } from '../modules/keys.js';

/** Clé d'un point mis en avant : un module, ou les tâches du jour. */
export const HIGHLIGHT_KEYS = [...MODULE_KEYS, 'TASKS'] as const;

/** Sortie structurée demandée à l'IA. */
export const briefOutputSchema = z.object({
  greeting: z
    .string()
    .describe('Short greeting, with the first name if provided. Max 6 words.'),
  text: z
    .string()
    .describe(
      '2 to 4 sentences, 90 words max (much shorter when there is little to say).',
    ),
  highlights: z
    .array(
      z.object({
        module: z.enum(HIGHLIGHT_KEYS),
        text: z.string().describe('Short phrase, max 12 words.'),
      }),
    )
    .describe('0 to 3 key points, each tied to a module key or TASKS.'),
});

export type BriefOutput = z.infer<typeof briefOutputSchema>;

/** Contenu enregistré (`Brief.content`) : la sortie de l'IA, nettoyée. */
export const briefContentSchema = z.object({
  greeting: z.string().max(80),
  text: z.string().max(900),
  highlights: z
    .array(
      z.object({ module: z.enum(HIGHLIGHT_KEYS), text: z.string().max(140) }),
    )
    .max(3),
});

export type BriefContent = z.infer<typeof briefContentSchema>;

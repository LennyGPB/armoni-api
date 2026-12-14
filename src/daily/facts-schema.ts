import { z } from 'zod';

import { MODULE_KEYS } from '../modules/keys.js';

/**
 * Faits du brief : tout ce que l'IA a le droit de mentionner. Collectés sans IA,
 * enregistrés avec le brief (`Brief.facts`) et relus avec ce schéma.
 */
const factValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const briefFactsSchema = z.object({
  date: z.string(),
  /** Jour de la semaine, dans la langue de l'utilisateur (calculé, pas par l'IA). */
  weekday: z.string(),
  firstName: z.string().nullable(),
  tasks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      time: z.string().nullable(),
      done: z.boolean(),
      module: z.string().nullable(),
    }),
  ),
  overdue: z.array(
    z.object({ id: z.string(), title: z.string(), day: z.string() }),
  ),
  /** Check-in de la veille : énergie basse → ton plus doux. */
  yesterday: z
    .object({
      mood: z.string().nullable(),
      energy: z.number().nullable(),
      postponedTasks: z.number(),
    })
    .nullable(),
  modules: z.array(
    z.object({
      module: z.enum(MODULE_KEYS),
      priority: z.number(),
      facts: z.record(z.string(), factValue),
    }),
  ),
  /** Progression : série en cours, quête presque finie, prochain niveau proche (anciens briefs : absent). */
  progress: z.record(z.string(), factValue).nullable().optional(),
});

export type BriefFacts = z.infer<typeof briefFactsSchema>;

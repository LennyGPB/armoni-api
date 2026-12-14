import { z } from 'zod';

import {
  dateRefSchema,
  isValidLocalDate,
  localTodayString,
  resolveDateRef,
} from '../../../dump/dates.js';

/**
 * Outils du dump propres au module Sport (partie partagée client / serveur).
 * L'exécution (base de données) est dans `./execute.ts` (serveur).
 */

export const SPORT_TOOL_NAMES = ['logWorkout', 'updateSportProfile'] as const;
export type SportToolName = (typeof SPORT_TOOL_NAMES)[number];

export const SPORT_GOALS = [
  'fitness',
  'muscle',
  'weightLoss',
  'endurance',
  'flexibility',
] as const;
export const SPORT_EQUIPMENT = ['none', 'dumbbells', 'gym'] as const;

// ─── Schémas vus par l'IA ────────────────────────────────────

export const sportToolInputSchemas = {
  logWorkout: z.object({
    activity: z
      .string()
      .describe(
        'Type of activity as said: "séance pecs", "musculation", "course", "foot", "vélo".',
      ),
    durationMin: z
      .number()
      .nullish()
      .describe(
        'Duration in minutes (1h → 60). Null if not said. Never estimate.',
      ),
    distanceKm: z
      .number()
      .nullish()
      .describe('Distance in km if said ("5 km" → 5). Null otherwise.'),
    sets: z
      .number()
      .nullish()
      .describe(
        'Number of sets if said ("3 séries de 10" → 3). Null otherwise.',
      ),
    reps: z
      .number()
      .nullish()
      .describe('Repetitions per set if said. Null otherwise.'),
    weightKg: z
      .number()
      .nullish()
      .describe('Load in kg if said. Null otherwise.'),
    exercise: z
      .string()
      .nullish()
      .describe(
        'The exercise when sets/reps are given ("tractions", "squats"). Null otherwise.',
      ),
    details: z
      .string()
      .nullish()
      .describe('Anything else worth keeping, as said. Null if nothing.'),
    when: dateRefSchema
      .nullish()
      .describe('When the workout happened. Null if not said.'),
  }),
  updateSportProfile: z.object({
    goal: z
      .enum(SPORT_GOALS)
      .nullish()
      .describe('New main sport goal, only if the user states one.'),
    equipment: z
      .enum(SPORT_EQUIPMENT)
      .nullish()
      .describe(
        '"je vais à la salle maintenant" → gym; "j\'ai des haltères" → dumbbells.',
      ),
    sessionsPerWeek: z
      .number()
      .nullish()
      .describe('New number of sessions per week, if said.'),
    reason: z.string().describe('Short quote of what the user said.'),
  }),
};

export const SPORT_TOOL_DESCRIPTIONS: Record<SportToolName, string> = {
  logWorkout:
    'A physical activity the user DID: a planned session ("séance pecs faite"), a run, gym, swim, bike, yoga, football, hike, a number of sets ("3 séries de 10 tractions")…',
  updateSportProfile:
    'A LASTING change to how the user trains ("je vais à la salle maintenant", "je veux me mettre à la course", "je passe à 4 séances par semaine"). Not for a one-off workout, and not when the user just starts a recurring activity (\"je vais courir 3 fois par semaine\" → createHabit only). The user confirms before anything changes.',
};

// ─── Arguments normalisés ────────────────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value ? value : null));

export const sportArgsSchemas = {
  logWorkout: z.object({
    activity: text(120),
    durationMin: z.number().int().positive().max(1440).nullable(),
    distanceKm: z.number().positive().max(500).nullable().default(null),
    sets: z.number().int().positive().max(30).nullable().default(null),
    reps: z.number().int().positive().max(500).nullable().default(null),
    weightKg: z.number().positive().max(500).nullable().default(null),
    exercise: optionalText(80).default(null),
    details: optionalText(500),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine(isValidLocalDate, 'invalid_date'),
    /** Séance du programme retrouvée par le serveur (null : séance libre). */
    planSessionId: z.string().max(40).nullable().default(null),
  }),
  updateSportProfile: z
    .object({
      goal: z.enum(SPORT_GOALS).nullable(),
      equipment: z.enum(SPORT_EQUIPMENT).nullable(),
      sessionsPerWeek: z.number().int().min(1).max(14).nullable(),
      reason: optionalText(200),
    })
    .refine((args) => args.goal || args.equipment || args.sessionsPerWeek, {
      path: ['goal'],
    }),
} as const;

const positive = (
  value: number | null | undefined,
  max: number,
  integer = true,
) =>
  value === null ||
  value === undefined ||
  !Number.isFinite(value) ||
  value <= 0 ||
  value > max
    ? null
    : integer
      ? Math.round(value)
      : Math.round(value * 100) / 100;

/** Appel brut de l'IA → arguments candidats (validés ensuite par le schéma du cœur du dump). */
export function normalizeSportCall(
  tool: SportToolName,
  input: unknown,
  ctx: { now: Date; timeZone: string },
): { tool: SportToolName; args: Record<string, unknown> } | null {
  switch (tool) {
    case 'logWorkout': {
      const parsed = sportToolInputSchemas.logWorkout.safeParse(input);
      if (!parsed.success) return null;
      const d = parsed.data;
      return {
        tool,
        args: {
          activity: d.activity,
          durationMin: positive(d.durationMin, 1440),
          distanceKm: positive(d.distanceKm, 500, false),
          sets: positive(d.sets, 30),
          reps: positive(d.reps, 500),
          weightKg: positive(d.weightKg, 500, false),
          exercise: d.exercise ?? null,
          details: d.details ?? null,
          date:
            resolveDateRef(d.when, { ...ctx, direction: 'past' })?.date ??
            localTodayString(ctx.now, ctx.timeZone),
          planSessionId: null,
        },
      };
    }
    case 'updateSportProfile': {
      const parsed = sportToolInputSchemas.updateSportProfile.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          goal: parsed.data.goal ?? null,
          equipment: parsed.data.equipment ?? null,
          sessionsPerWeek: positive(parsed.data.sessionsPerWeek, 14),
          reason: parsed.data.reason,
        },
      };
    }
  }
}

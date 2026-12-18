import { z } from 'zod';

/**
 * Module Sport : formats partagés client / serveur (programme, réglages).
 * Le programme est une semaine type, générée par l'IA puis validée ici.
 */

export const EXERCISE_KINDS = ['strength', 'cardio', 'mobility'] as const;
export type ExerciseKind = (typeof EXERCISE_KINDS)[number];

export const SPORT_MOMENTS = ['MORNING', 'AFTERNOON', 'EVENING'] as const;

/** Clé stable d'un exercice (suivi des progrès) : nom normalisé. */
export function exerciseKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

export const exerciseSchema = z.object({
  key: z.string().min(1).max(60),
  name: z.string().trim().min(1).max(80),
  /** Exécution, en une phrase courte. */
  description: z.string().trim().max(200),
  kind: z.enum(EXERCISE_KINDS),
  sets: z.number().int().min(1).max(8),
  reps: z.number().int().min(1).max(50).nullable(),
  durationSec: z.number().int().min(5).max(7200).nullable(),
  weightKg: z.number().min(0).max(400).nullable(),
  restSec: z.number().int().min(0).max(300),
});
export type Exercise = z.infer<typeof exerciseSchema>;

export const planSessionSchema = z.object({
  id: z.string().min(1).max(40),
  /** 1 = lundi … 7 = dimanche. */
  day: z.number().int().min(1).max(7),
  title: z.string().trim().min(1).max(60),
  focus: z.string().trim().max(80),
  durationMin: z.number().int().min(5).max(240),
  moment: z.enum(SPORT_MOMENTS).nullable(),
  exercises: z.array(exerciseSchema).min(1).max(10),
  /** Créée ou modifiée par l'utilisateur : gardée telle quelle quand l'IA refait le programme. */
  custom: z.boolean().optional(),
  /** Jour local d'ajout : avant, elle n'était pas prévue (ni ratée, ni à rattraper). */
  since: z.string().max(10).optional(),
});
export type PlanSession = z.infer<typeof planSessionSchema>;

export const planSessionsSchema = z.array(planSessionSchema).max(7);

/** Réglages du module (réponses d'onboarding + préférences). */
export const sportSettingsSchema = z.object({
  goal: z.array(z.string()).catch([]),
  level: z.string().nullable().catch(null),
  equipment: z.string().nullable().catch(null),
  sessionsPerWeek: z.number().int().min(0).max(14).nullable().catch(null),
  preferredDays: z.array(z.number().int().min(1).max(7)).max(7).catch([]),
  maxMinutes: z.number().int().min(10).max(240).nullable().catch(null),
  /** Zones à ménager, en texte libre (jamais un diagnostic). */
  careAreas: z.string().max(200).nullable().catch(null),
});
export type SportSettings = z.infer<typeof sportSettingsSchema>;

export function readSportSettings(value: unknown): SportSettings {
  const base = typeof value === 'object' && value !== null ? value : {};
  return sportSettingsSchema.parse({
    goal: [],
    level: null,
    equipment: null,
    sessionsPerWeek: null,
    preferredDays: [],
    maxMinutes: null,
    careAreas: null,
    ...base,
  });
}

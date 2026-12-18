import { z } from 'zod';

import type { LocalDay } from '../../daily/day.js';

import {
  EXERCISE_KINDS,
  exerciseKey,
  planSessionSchema,
  type Exercise,
  type PlanSession,
} from './types.js';

/** Séance écrite par l'utilisateur (création, ou modification d'une séance du programme). */
export const customSessionSchema = z.object({
  title: planSessionSchema.shape.title,
  day: planSessionSchema.shape.day,
  exercises: z
    .array(
      z
        .object({
          name: z.string().trim().min(1).max(80),
          description: z.string().trim().max(200).default(''),
          kind: z.enum(EXERCISE_KINDS).optional(),
          sets: z.number().int().min(1).max(8),
          reps: z.number().int().min(1).max(50).nullable(),
          durationSec: z.number().int().min(5).max(7200).nullable(),
          weightKg: z.number().min(0).max(400).nullable(),
          restSec: z.number().int().min(0).max(300),
        })
        .refine((e) => (e.reps === null) !== (e.durationSec === null)),
    )
    .min(1)
    .max(10),
});
export type CustomSessionInput = z.infer<typeof customSessionSchema>;

/** Secondes pour une répétition, en moyenne. */
const REP_SEC = 4;

/** Durée estimée d'une séance (effort + repos), arrondie aux 5 minutes. */
export function estimateMinutes(
  exercises: Pick<Exercise, 'sets' | 'reps' | 'durationSec' | 'restSec'>[],
): number {
  const seconds = exercises.reduce(
    (sum, e) =>
      sum + e.sets * ((e.durationSec ?? (e.reps ?? 0) * REP_SEC) + e.restSec),
    0,
  );
  return Math.min(240, Math.max(5, Math.ceil(seconds / 300) * 5));
}

/**
 * Programme avec la séance de l'utilisateur. Une seule séance par jour : celle qui occupait
 * ce jour est remplacée. `id` : séance modifiée (sinon, création). Null si `id` est inconnu.
 */
export function withCustomSession(
  sessions: PlanSession[],
  input: CustomSessionInput,
  today: LocalDay,
  newId: string,
  id: string | null = null,
): PlanSession[] | null {
  const old = id ? sessions.find((s) => s.id === id) : undefined;
  if (id && !old) return null;
  const session: PlanSession = {
    id: old?.id ?? newId,
    day: input.day,
    title: input.title,
    focus: old?.focus ?? '',
    durationMin: estimateMinutes(input.exercises),
    moment: old?.moment ?? null,
    exercises: input.exercises.map((e) => ({
      ...e,
      key: exerciseKey(e.name) || 'exercice',
      kind: e.kind ?? (e.reps === null ? 'cardio' : 'strength'),
    })),
    custom: true,
    // Même jour : rien ne change pour la semaine en cours.
    ...(old && old.day === input.day
      ? old.since
        ? { since: old.since }
        : {}
      : { since: today }),
  };
  return [
    ...sessions.filter((s) => s.id !== session.id && s.day !== session.day),
    session,
  ].sort((a, b) => a.day - b.day);
}

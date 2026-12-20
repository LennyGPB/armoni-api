import { revalidatePath } from '../../rpc/next.js';
import { z } from 'zod';

import { auth } from '../../rpc/next.js';
import { getUserClock } from '../../daily/clock.js';
import { prisma } from '../../prisma/client.js';
import { allowRequest } from '../../common/rate-limit.js';

import { generatePlan } from './ai/plan.js';
import { customSessionSchema, withCustomSession } from './custom.js';
import {
  getActivePlan,
  getSportSettings,
  markSessionDone,
  saveWorkout,
  unmarkSessionDone,
  type WorkoutRecap,
} from './service.js';
import { exerciseKey } from './types.js';

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

function refresh() {
  revalidatePath('/');
  revalidatePath('/sport');
  revalidatePath('/routines');
}

export type PlanActionResult =
  | { ok: true }
  | { ok: false; error: 'unauthorized' | 'invalid' | 'rate_limited' | 'ai' };

/** Génère (ou régénère, ou modifie en langage naturel) le programme de la semaine. */
export async function generatePlanAction(
  instruction: unknown,
): Promise<PlanActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = z
    .string()
    .trim()
    .max(300)
    .nullable()
    .safeParse(instruction ?? null);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  if (!allowRequest(`sport-plan:${id}`, 5, 10 * 60_000))
    return { ok: false, error: 'rate_limited' };
  // Le module est actif dès qu'on lui demande un programme.
  await prisma.userModule.upsert({
    where: { userId_key: { userId: id, key: 'SPORT' } },
    create: { userId: id, key: 'SPORT', enabled: true },
    update: {},
  });
  const result = await generatePlan(id, parsed.data || null);
  refresh();
  revalidatePath('/sport/program');
  return result.ok
    ? { ok: true }
    : { ok: false, error: result.error === 'invalid' ? 'invalid' : 'ai' };
}

/** Crée une séance de l'utilisateur (sans programme, elle en ouvre un), ou en modifie une. */
export async function saveSessionAction(
  input: unknown,
  sessionId: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = customSessionSchema.safeParse(input);
  const target = z
    .string()
    .min(1)
    .max(40)
    .nullable()
    .safeParse(sessionId ?? null);
  if (!id || !parsed.success || !target.success) return { ok: false };
  const clock = await getUserClock(id);
  const ok = await prisma.$transaction(async (tx) => {
    const plan = await getActivePlan(id, tx);
    const sessions = withCustomSession(
      plan?.sessions ?? [],
      parsed.data,
      clock.today,
      `c${Date.now().toString(36)}`,
      target.data,
    );
    if (!sessions) return false;
    if (plan)
      await tx.workoutPlan.update({
        where: { id: plan.id },
        data: { sessions },
      });
    else {
      await tx.workoutPlan.updateMany({
        where: { userId: id, active: true },
        data: { active: false },
      });
      await tx.workoutPlan.create({ data: { userId: id, sessions } });
      await tx.userModule.upsert({
        where: { userId_key: { userId: id, key: 'SPORT' } },
        create: { userId: id, key: 'SPORT', enabled: true },
        update: {},
      });
    }
    return true;
  });
  refresh();
  revalidatePath('/sport/program');
  return { ok };
}

/** Retire une séance du programme ; la dernière retirée, il n'y a plus de programme. */
export async function deleteSessionAction(
  sessionId: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = z.string().min(1).max(40).safeParse(sessionId);
  if (!id || !parsed.success) return { ok: false };
  const ok = await prisma.$transaction(async (tx) => {
    const plan = await getActivePlan(id, tx);
    const sessions = plan?.sessions.filter((s) => s.id !== parsed.data);
    if (!plan || !sessions || sessions.length === plan.sessions.length)
      return false;
    await tx.workoutPlan.update({
      where: { id: plan.id },
      data: sessions.length > 0 ? { sessions } : { active: false },
    });
    return true;
  });
  refresh();
  revalidatePath('/sport/program');
  return { ok };
}

const setSchema = z.object({
  name: z.string().trim().min(1).max(80),
  reps: z.number().int().min(0).max(500).nullable(),
  weightKg: z.number().min(0).max(500).nullable(),
  durationSec: z.number().int().min(0).max(7200).nullable(),
});

const workoutSchema = z.object({
  planSessionId: z.string().max(40).nullable(),
  title: z.string().trim().min(1).max(120),
  durationMin: z.number().int().min(1).max(600).nullable(),
  light: z.boolean(),
  sets: z.array(setSchema).max(200),
});

export type SaveWorkoutResult =
  | ({ ok: true } & WorkoutRecap)
  | { ok: false; error: 'unauthorized' | 'invalid' };

/** Fin de séance (vue séance) : enregistre les séries faites, renvoie le récapitulatif. */
export async function saveWorkoutAction(
  input: unknown,
): Promise<SaveWorkoutResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = workoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const clock = await getUserClock(id);
  const recap = await prisma.$transaction((tx) =>
    saveWorkout(
      id,
      {
        date: clock.today,
        title: parsed.data.title,
        planSessionId: parsed.data.planSessionId,
        durationMin: parsed.data.durationMin,
        distanceKm: null,
        light: parsed.data.light,
        notes: null,
        source: 'APP',
        sets: parsed.data.sets.map((set) => ({
          exerciseKey: exerciseKey(set.name),
          exerciseName: set.name,
          reps: set.reps,
          weightKg: set.weightKg,
          durationSec: set.durationSec,
        })),
      },
      tx,
    ),
  );
  refresh();
  return { ok: true, ...recap };
}

/** Coche (ou décoche) une séance du programme comme faite aujourd'hui. */
export async function setSessionDoneAction(
  sessionId: unknown,
  done: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = z
    .object({ sessionId: z.string().min(1).max(40), done: z.boolean() })
    .safeParse({ sessionId, done });
  if (!id || !parsed.success) return { ok: false };
  const clock = await getUserClock(id);
  let ok = true;
  if (parsed.data.done)
    ok = await markSessionDone(clock, parsed.data.sessionId);
  else await unmarkSessionDone(clock, parsed.data.sessionId);
  refresh();
  return { ok };
}

/** Supprime une séance de l'historique (notée par erreur). */
export async function deleteWorkoutAction(
  workoutId: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = z.string().min(1).max(64).safeParse(workoutId);
  if (!id || !parsed.success) return { ok: false };
  const { count } = await prisma.workout.deleteMany({
    where: { id: parsed.data, userId: id },
  });
  refresh();
  return { ok: count === 1 };
}

const settingsSchema = z.object({
  preferredDays: z.array(z.number().int().min(1).max(7)).max(7),
  maxMinutes: z.number().int().min(10).max(240).nullable(),
  careAreas: z.string().trim().max(200).nullable(),
});

/** Préférences : jours préférés, durée max d'une séance, zones à ménager (texte libre). */
export async function updateSportSettings(
  input: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = settingsSchema.safeParse(input);
  if (!id || !parsed.success) return { ok: false };
  const current = await getSportSettings(id);
  const settings = {
    ...current,
    preferredDays: [...new Set(parsed.data.preferredDays)].sort(),
    maxMinutes: parsed.data.maxMinutes,
    careAreas: parsed.data.careAreas || null,
  };
  await prisma.userModule.upsert({
    where: { userId_key: { userId: id, key: 'SPORT' } },
    create: { userId: id, key: 'SPORT', enabled: true, settings },
    update: { settings },
  });
  revalidatePath('/sport/program');
  return { ok: true };
}

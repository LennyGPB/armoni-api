import { revalidatePath } from '../../rpc/next.js';
import { z } from 'zod';

import { auth } from '../../rpc/next.js';
import { getUserClock } from '../../daily/clock.js';
import { isLocalDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';

import { generateHabitIdeas, type HabitIdea } from './ai/ideas.js';
import { allowRequest } from '../../common/rate-limit.js';
import {
  checkHabitOn,
  createHabitRecord,
  getHabitViews,
  habitInputSchema,
  nextPauses,
  readPauses,
  uncheckHabitOn,
} from './service.js';

export type RoutinesActionResult =
  { ok: true } | { ok: false; error: 'unauthorized' | 'invalid' };

const idSchema = z.string().min(1).max(64);

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

function refresh() {
  revalidatePath('/');
  revalidatePath('/routines');
}

/** Coche / décoche une habitude (aujourd'hui par défaut, ou un jour passé). */
export async function toggleHabitCheck(
  input: unknown,
): Promise<RoutinesActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = z
    .object({
      habitId: idSchema,
      done: z.boolean(),
      day: z.string().refine(isLocalDay).optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const clock = await getUserClock(id);
  const day =
    parsed.data.day && parsed.data.day <= clock.today
      ? parsed.data.day
      : clock.today;
  if (parsed.data.done) {
    if (!(await checkHabitOn(id, parsed.data.habitId, day, 'TAP')))
      return { ok: false, error: 'invalid' };
  } else {
    await uncheckHabitOn(id, parsed.data.habitId, day);
  }
  refresh();
  return { ok: true };
}

export async function createHabit(
  input: unknown,
): Promise<RoutinesActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = habitInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  await createHabitRecord(id, parsed.data);
  refresh();
  return { ok: true };
}

export async function updateHabit(
  habitId: unknown,
  input: unknown,
): Promise<RoutinesActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsedId = idSchema.safeParse(habitId);
  const parsed = habitInputSchema.safeParse(input);
  if (!parsedId.success || !parsed.success)
    return { ok: false, error: 'invalid' };
  const { count } = await prisma.habit.updateMany({
    where: { id: parsedId.data, userId: id },
    data: parsed.data,
  });
  if (count !== 1) return { ok: false, error: 'invalid' };
  refresh();
  revalidatePath(`/routines/${parsedId.data}`);
  return { ok: true };
}

/** Pause / reprise / archive. */
export async function setHabitStatus(
  habitId: unknown,
  status: unknown,
): Promise<RoutinesActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsedId = idSchema.safeParse(habitId);
  const parsedStatus = z
    .enum(['ACTIVE', 'PAUSED', 'ARCHIVED'])
    .safeParse(status);
  if (!parsedId.success || !parsedStatus.success)
    return { ok: false, error: 'invalid' };
  const [clock, habit] = await Promise.all([
    getUserClock(id),
    prisma.habit.findFirst({
      where: { id: parsedId.data, userId: id },
      select: { pauses: true },
    }),
  ]);
  if (!habit) return { ok: false, error: 'invalid' };
  const pauses =
    parsedStatus.data === 'ARCHIVED'
      ? readPauses(habit.pauses)
      : nextPauses(readPauses(habit.pauses), parsedStatus.data, clock.today);
  await prisma.habit.update({
    where: { id: parsedId.data },
    data: { status: parsedStatus.data, pauses },
  });
  refresh();
  revalidatePath(`/routines/${parsedId.data}`);
  return { ok: true };
}

/** Applique la suggestion d'allègement calculée pour cette habitude. */
export async function applyAdjustment(
  habitId: unknown,
): Promise<RoutinesActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsedId = idSchema.safeParse(habitId);
  if (!parsedId.success) return { ok: false, error: 'invalid' };
  const clock = await getUserClock(id);
  const [view] = await getHabitViews(id, clock.today, clock.timeZone, {
    habitId: parsedId.data,
  });
  const adjustment = view?.adjustment;
  if (!adjustment) return { ok: false, error: 'invalid' };
  if (adjustment.kind === 'pause')
    return setHabitStatus(parsedId.data, 'PAUSED');
  await prisma.habit.update({
    where: { id: parsedId.data },
    data:
      adjustment.kind === 'frequency'
        ? {
            frequency: 'WEEKLY',
            timesPerWeek: adjustment.timesPerWeek,
            weekdays: [],
          }
        : { targetMinutes: adjustment.minutes },
  });
  refresh();
  return { ok: true };
}

/** Ignore la suggestion : elle ne revient pas avant 3 semaines. */
export async function dismissAdjustment(
  habitId: unknown,
): Promise<RoutinesActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsedId = idSchema.safeParse(habitId);
  if (!parsedId.success) return { ok: false, error: 'invalid' };
  await prisma.habit.updateMany({
    where: { id: parsedId.data, userId: id },
    data: { adjustDismissedAt: new Date() },
  });
  refresh();
  return { ok: true };
}

/** 3 idées d'habitudes générées par l'IA (utilisateur sans habitude). */
export async function suggestHabitIdeas(): Promise<HabitIdea[]> {
  const id = await userId();
  if (!id) return [];
  if (!allowRequest(`habit-ideas:${id}`, 5, 60_000)) return [];
  return generateHabitIdeas(id);
}

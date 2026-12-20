import { revalidatePath } from '../rpc/next.js';
import { z } from 'zod';

import { auth } from '../rpc/next.js';
import { getUserClock } from '../daily/clock.js';
import { isLocalDay, localInstant, localTime, shiftDay } from '../daily/day.js';
import { prisma } from '../prisma/client.js';
import { completeReview, skipReview } from '../review/service.js';

const daySchema = z.string().refine(isLocalDay);

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

export async function completeReviewAction(
  input: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  if (!id) return { ok: false };
  const ok = await completeReview(id, input);
  revalidatePath('/');
  revalidatePath('/review');
  return { ok };
}

export async function skipReviewAction(
  week: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = daySchema.safeParse(week);
  if (!id || !parsed.success) return { ok: false };
  const ok = await skipReview(id, parsed.data);
  revalidatePath('/');
  revalidatePath('/review');
  return { ok };
}

const rescheduleSchema = z.object({
  id: z.string().min(1).max(64),
  day: daySchema,
});

/** Replanifier une tâche qui traîne (même heure, autre jour ; dans les 4 semaines). */
export async function rescheduleTaskAction(
  input: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = rescheduleSchema.safeParse(input);
  if (!id || !parsed.success) return { ok: false };
  const clock = await getUserClock(id);
  const { day } = parsed.data;
  if (day < clock.today || day > shiftDay(clock.today, 28))
    return { ok: false };
  const task = await prisma.item.findFirst({
    where: { id: parsed.data.id, userId: id, type: 'TASK' },
    select: { date: true },
  });
  if (!task) return { ok: false };
  const time = task.date ? localTime(task.date, clock.timeZone) : '00:00';
  await prisma.item.update({
    where: { id: parsed.data.id },
    data: { date: localInstant(day, time, clock.timeZone), taskStatus: 'TODO' },
  });
  revalidatePath('/');
  return { ok: true };
}

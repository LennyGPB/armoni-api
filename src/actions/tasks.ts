import { revalidatePath } from '../rpc/next.js';
import { z } from 'zod';

import { auth } from '../rpc/next.js';
import { postponeOwnedTask } from '../daily/tasks.server.js';
import { prisma } from '../prisma/client.js';

export type TaskActionResult =
  { ok: true } | { ok: false; error: 'unauthorized' | 'invalid' };

const idSchema = z.string().min(1).max(64);
const statusSchema = z.object({
  id: idSchema,
  status: z.enum(['TODO', 'DONE', 'SKIPPED']),
});

/** Fait / à refaire / abandonnée (tap dans le programme du jour ou au check-in). */
export async function setTaskStatus(input: unknown): Promise<TaskActionResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, error: 'unauthorized' };
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { id, status } = parsed.data;
  const { count } = await prisma.item.updateMany({
    where: { id, userId, type: 'TASK' },
    data: {
      taskStatus: status,
      completedAt: status === 'DONE' ? new Date() : null,
    },
  });
  if (count !== 1) return { ok: false, error: 'invalid' };
  revalidatePath('/');
  return { ok: true };
}

/** Reporter à demain (même heure locale). */
export async function postponeTask(input: unknown): Promise<TaskActionResult> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, error: 'unauthorized' };
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const ok = await postponeOwnedTask(userId, parsed.data);
  if (!ok) return { ok: false, error: 'invalid' };
  revalidatePath('/');
  return { ok: true };
}

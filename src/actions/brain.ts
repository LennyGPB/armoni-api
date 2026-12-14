import { revalidatePath } from '../rpc/next.js';
import { z } from 'zod';

import { auth } from '../rpc/next.js';
import { prisma } from '../prisma/client.js';

const idSchema = z.string().min(1).max(40);
const renameSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1).max(80),
});

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

export async function renameConversationAction(
  input: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = renameSchema.safeParse(input);
  if (!id || !parsed.success) return { ok: false };
  const { count } = await prisma.brainConversation.updateMany({
    where: { id: parsed.data.id, userId: id },
    data: { title: parsed.data.title },
  });
  revalidatePath('/brain');
  return { ok: count > 0 };
}

export async function deleteConversationAction(
  input: unknown,
): Promise<{ ok: boolean }> {
  const id = await userId();
  const parsed = idSchema.safeParse(input);
  if (!id || !parsed.success) return { ok: false };
  const { count } = await prisma.brainConversation.deleteMany({
    where: { id: parsed.data, userId: id },
  });
  revalidatePath('/brain');
  return { ok: count > 0 };
}

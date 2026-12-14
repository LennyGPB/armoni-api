import { revalidatePath } from '../rpc/next.js';
import { z } from 'zod';

import { auth } from '../rpc/next.js';
import { prisma } from '../prisma/client.js';
import { MODULE_KEYS } from '../modules/keys.js';

const orderSchema = z
  .array(z.enum(MODULE_KEYS))
  .max(MODULE_KEYS.length)
  .refine((keys) => new Set(keys).size === keys.length);

/** Nouvel ordre des modules actifs (glisser-déposer sur la page Modules). */
export async function reorderModulesAction(
  input: unknown,
): Promise<{ ok: boolean }> {
  const session = await auth();
  const userId = session?.user?.id;
  const parsed = orderSchema.safeParse(input);
  if (!userId || !parsed.success) return { ok: false };

  await prisma.$transaction(
    parsed.data.map((key, index) =>
      prisma.userModule.updateMany({
        where: { userId, key },
        data: { position: index + 1 },
      }),
    ),
  );
  revalidatePath('/');
  return { ok: true };
}

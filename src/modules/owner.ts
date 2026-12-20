import { z } from 'zod';

import { isLocalDay } from '../daily/day.js';
import { prisma } from '../prisma/client.js';
import { auth } from '../rpc/next.js';

import type { ModuleKey } from './keys.js';

/** Briques communes des actions de module (Mental, Sommeil, Animaux, Couple). */

export type ActionResult =
  { ok: true; id?: string } | { ok: false; error: 'unauthorized' | 'invalid' };

export const INVALID: ActionResult = { ok: false, error: 'invalid' };

export const idSchema = z.string().min(1).max(64);
export const daySchema = z.string().refine(isLocalDay);
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export async function currentUser(): Promise<string | null> {
  return (await auth())?.user.id ?? null;
}

/** Se servir d'un module l'active (s'il n'a jamais été réglé). */
export async function enableModule(userId: string, key: ModuleKey) {
  await prisma.userModule.upsert({
    where: { userId_key: { userId, key } },
    create: { userId, key, enabled: true },
    update: {},
  });
}

export async function isEnabled(
  userId: string,
  key: ModuleKey,
): Promise<boolean> {
  const row = await prisma.userModule.findUnique({
    where: { userId_key: { userId, key } },
    select: { enabled: true },
  });
  return row?.enabled ?? false;
}

/** Réglages d'un module (réponses d'onboarding + réglages propres). */
export async function moduleSettings(
  userId: string,
  key: ModuleKey,
): Promise<Record<string, unknown>> {
  const row = await prisma.userModule.findUnique({
    where: { userId_key: { userId, key } },
    select: { settings: true },
  });
  const value = row?.settings;
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

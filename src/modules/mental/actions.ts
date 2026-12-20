import { z } from 'zod';

import { getUserClock } from '../../daily/clock.js';
import { dayToDbDate } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import {
  currentUser,
  enableModule,
  idSchema,
  INVALID,
  type ActionResult,
} from '../owner.js';

import { MOOD_TAGS } from './mood.js';

const moodSchema = z.strictObject({
  mood: z.number().int().min(1).max(5),
  tags: z.array(z.enum(MOOD_TAGS)).max(MOOD_TAGS.length).default([]),
  note: z.string().trim().max(500).nullable().default(null),
});

/** Humeur du jour (la refaire la remplace). */
export async function saveMoodAction(input: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = moodSchema.safeParse(input);
  if (!userId || !parsed.success) return INVALID;
  const { today } = await getUserClock(userId);
  const data = { ...parsed.data, note: parsed.data.note || null };
  await enableModule(userId, 'MENTAL');
  const date = dayToDbDate(today);
  await prisma.moodLog.upsert({
    where: { userId_date: { userId, date } },
    create: { userId, date, ...data },
    update: data,
  });
  return { ok: true };
}

const MAX_PER_DAY = 10;

export async function addGratitudeAction(
  input: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = z.string().trim().min(1).max(280).safeParse(input);
  if (!userId || !parsed.success) return INVALID;
  const { today } = await getUserClock(userId);
  const date = dayToDbDate(today);
  if (
    (await prisma.gratitude.count({ where: { userId, date } })) >= MAX_PER_DAY
  )
    return INVALID;
  await enableModule(userId, 'MENTAL');
  const note = await prisma.gratitude.create({
    data: { userId, date, text: parsed.data },
    select: { id: true },
  });
  return { ok: true, id: note.id };
}

export async function deleteGratitudeAction(
  id: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = idSchema.safeParse(id);
  if (!userId || !parsed.success) return INVALID;
  await prisma.gratitude.deleteMany({ where: { id: parsed.data, userId } });
  return { ok: true };
}

/** Respiration terminée (une minute au moins : une séance quittée tout de suite ne compte pas). */
export async function logBreathAction(seconds: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = z.number().int().min(55).max(1800).safeParse(seconds);
  if (!userId || !parsed.success) return INVALID;
  const { today } = await getUserClock(userId);
  await enableModule(userId, 'MENTAL');
  await prisma.breathSession.create({
    data: { userId, date: dayToDbDate(today), seconds: parsed.data },
  });
  return { ok: true };
}

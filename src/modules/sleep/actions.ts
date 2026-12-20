import { z } from 'zod';

import { getUserClock } from '../../daily/clock.js';
import { dayToDbDate, shiftDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import {
  currentUser,
  daySchema,
  enableModule,
  INVALID,
  timeSchema,
  type ActionResult,
} from '../owner.js';

import { nightDuration, SLEEP_FACTORS } from './rhythm.js';
import { alignDailyTimes, setAligned } from './service.js';

const nightSchema = z.strictObject({
  day: daySchema,
  bedTime: timeSchema,
  wakeTime: timeSchema,
  quality: z.number().int().min(1).max(3).nullable(),
  factors: z.array(z.enum(SLEEP_FACTORS)).max(SLEEP_FACTORS.length),
});

/** Une nuit, rangée au jour du réveil (la refaire la remplace). */
export async function saveNightAction(input: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = nightSchema.safeParse(input);
  if (!userId || !parsed.success) return INVALID;
  const { today } = await getUserClock(userId);
  const { day, ...night } = parsed.data;
  const durationMin = nightDuration(night.bedTime, night.wakeTime);
  if (day > today || day < shiftDay(today, -60) || durationMin === null)
    return INVALID;
  const date = dayToDbDate(day);
  const data = { ...night, durationMin };
  await enableModule(userId, 'SLEEP');
  await prisma.sleepLog.upsert({
    where: { userId_date: { userId, date } },
    create: { userId, date, ...data },
    update: data,
  });
  await alignDailyTimes(userId, today);
  return { ok: true };
}

export async function deleteNightAction(day: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = daySchema.safeParse(day);
  if (!userId || !parsed.success) return INVALID;
  await prisma.sleepLog.deleteMany({
    where: { userId, date: dayToDbDate(parsed.data) },
  });
  return { ok: true };
}

/** Caler (ou non) le brief et le check-in sur le sommeil. */
export async function setAlignAction(align: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = z.boolean().safeParse(align);
  if (!userId || !parsed.success) return INVALID;
  await enableModule(userId, 'SLEEP');
  await setAligned(userId, parsed.data);
  if (parsed.data)
    await alignDailyTimes(userId, (await getUserClock(userId)).today);
  return { ok: true };
}

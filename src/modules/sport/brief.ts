import { dayToDbDate, shiftDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';

import type { BriefContext, BriefSection } from '../types.js';
import { newRecords } from './records.js';
import { getWeek } from './service.js';

/**
 * Faits Sport du brief : la séance du jour (titre, durée, moment), la semaine (« 2 sur 4 »),
 * et un record récent (7 derniers jours). Rien sans programme ni séance récente.
 */
export async function sportBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const { plan, week } = await getWeek(ctx.userId, ctx.date);
  const recent = await prisma.workout.findMany({
    where: {
      userId: ctx.userId,
      date: { gte: dayToDbDate(shiftDay(ctx.date, -60)) },
    },
    orderBy: { date: 'asc' },
    select: {
      date: true,
      sets: {
        select: {
          exerciseKey: true,
          exerciseName: true,
          reps: true,
          weightKg: true,
          durationSec: true,
        },
      },
    },
  });
  if (!plan && recent.length === 0) return null;

  let record: { name: string; value: number; unit: string } | null = null;
  const before: Parameters<typeof newRecords>[0] = [];
  const weekAgo = dayToDbDate(shiftDay(ctx.date, -7));
  for (const workout of recent) {
    if (workout.date >= weekAgo) {
      const found = newRecords(before, workout.sets).at(-1);
      if (found)
        record = {
          name: found.exerciseName,
          value: found.value,
          unit:
            found.kind === 'weight'
              ? 'kg'
              : found.kind === 'duration'
                ? 's'
                : 'reps',
        };
    }
    before.push(...workout.sets);
  }

  const session = week.today?.session ?? null;
  return {
    module: 'SPORT',
    priority: session ? 3 : 1,
    facts: {
      todaySession: session?.title ?? null,
      todaySessionMinutes: session?.durationMin ?? null,
      todaySessionMoment: session?.moment ?? null,
      todaySessionCatchUp: week.today?.moved ?? false,
      sessionsDoneThisWeek: week.done,
      sessionsPlannedThisWeek: week.planned,
      recentRecordExercise: record?.name ?? null,
      recentRecordValue: record?.value ?? null,
      recentRecordUnit: record?.unit ?? null,
    },
  };
}

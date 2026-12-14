import { getUserClock } from '../../daily/clock.js';

import type { BriefContext, BriefSection } from '../types.js';
import { getHabitViews } from './service.js';

/**
 * Faits Routines du brief : habitudes prévues aujourd'hui, meilleure série, série qui se joue
 * aujourd'hui, et suggestion d'allègement éventuelle. Rien si aucune habitude n'est active.
 */
export async function routinesBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const clock = await getUserClock(ctx.userId);
  const habits = (
    await getHabitViews(ctx.userId, ctx.date, clock.timeZone, {
      calendarDays: 1,
    })
  ).filter((habit) => habit.status === 'ACTIVE');
  if (habits.length === 0) return null;

  const due = habits.filter((habit) => habit.dueToday);
  const best = [...habits].sort(
    (a, b) => b.streak.current - a.streak.current,
  )[0];
  const atRisk = due.find((habit) => habit.streak.atRisk) ?? null;
  const adjust = habits.find((habit) => habit.adjustment) ?? null;
  const adjustment = adjust?.adjustment ?? null;

  return {
    module: 'ROUTINES',
    priority: atRisk ? 3 : 2,
    facts: {
      habitsToday: due.map((habit) => habit.name).join(', ') || null,
      habitsTodayCount: due.length,
      habitsDoneToday: due.filter((habit) => habit.doneToday).length,
      bestStreakHabit: best && best.streak.current > 0 ? best.name : null,
      bestStreak: best && best.streak.current > 0 ? best.streak.current : null,
      bestStreakUnit: best && best.streak.current > 0 ? best.streak.unit : null,
      streakAtRiskHabit: atRisk?.name ?? null,
      streakAtRisk: atRisk?.streak.current ?? null,
      adjustHabit: adjust?.name ?? null,
      adjustKind: adjustment?.kind ?? null,
      adjustTimesPerWeek:
        adjustment?.kind === 'frequency' ? adjustment.timesPerWeek : null,
      adjustMinutes:
        adjustment?.kind === 'duration' ? adjustment.minutes : null,
    },
  };
}

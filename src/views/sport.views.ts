import { Controller, Get } from '@nestjs/common';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { dbDateToDay } from '../daily/day.js';
import {
  getActivePlan,
  getSportOverview,
  getSportSettings,
} from '../modules/sport/service.js';
import { prisma } from '../prisma/client.js';

/** Lectures du module Sport (miroir des pages /sport de fluid-web). */
@Controller('views/sport')
export class SportViews {
  /** Page Sport : séance du jour, semaine, progrès (sans programme : `hasPlan` faux). */
  @Get()
  async page(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const overview = await getSportOverview(clock);
    return {
      today: clock.today,
      hasPlan: overview.plan !== null,
      session: overview.today,
      todayDone: overview.todayDone,
      doneToday: overview.doneToday,
      week: overview.week,
      records: overview.records,
      progress: overview.progress,
    };
  }

  /** Programme : la semaine type et les préférences. */
  @Get('program')
  async program(@CurrentUserId() userId: string) {
    const [plan, settings] = await Promise.all([
      getActivePlan(userId),
      getSportSettings(userId),
    ]);
    return {
      plan: plan
        ? {
            sessions: plan.sessions,
            note: plan.note,
            instruction: plan.instruction,
            createdAt: plan.createdAt.toISOString(),
          }
        : null,
      settings: {
        preferredDays: settings.preferredDays,
        maxMinutes: settings.maxMinutes,
        careAreas: settings.careAreas,
      },
    };
  }

  /** Historique des séances (les plus récentes d'abord). */
  @Get('history')
  async history(@CurrentUserId() userId: string) {
    const workouts = await prisma.workout.findMany({
      where: { userId },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 60,
      select: {
        id: true,
        date: true,
        title: true,
        kind: true,
        durationMin: true,
        distanceKm: true,
        _count: { select: { sets: true } },
      },
    });
    return {
      entries: workouts.map((w) => ({
        id: w.id,
        date: dbDateToDay(w.date),
        title: w.title,
        kind: w.kind,
        durationMin: w.durationMin,
        distanceKm: w.distanceKm,
        sets: w._count.sets,
      })),
    };
  }
}

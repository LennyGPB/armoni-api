import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { dbDateToDay } from '../daily/day.js';
import { getHabitViews } from '../modules/routines/service.js';
import { prisma } from '../prisma/client.js';

const idSchema = z.string().min(1).max(64);

/** Lectures du module Routines (miroir des pages /routines de fluid-web). */
@Controller('views/routines')
export class RoutinesViews {
  @Get()
  async page(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const [habits, profile] = await Promise.all([
      getHabitViews(userId, clock.today, clock.timeZone),
      prisma.userProfile.findUnique({
        where: { userId },
        select: { aspirations: true },
      }),
    ]);
    return {
      today: clock.today,
      habits,
      aspirations: profile?.aspirations ?? [],
    };
  }

  @Get(':habitId')
  async habit(
    @CurrentUserId() userId: string,
    @Param('habitId', { schema: idSchema }) habitId: string,
  ) {
    const clock = await getUserClock(userId);
    const [views, checks, profile] = await Promise.all([
      getHabitViews(userId, clock.today, clock.timeZone, {
        habitId,
        calendarDays: 91,
        includeArchived: true,
      }),
      prisma.habitCheck.findMany({
        where: { userId, habitId },
        orderBy: { date: 'desc' },
        take: 30,
        select: { date: true, source: true },
      }),
      prisma.userProfile.findUnique({
        where: { userId },
        select: { aspirations: true },
      }),
    ]);
    const habit = views[0];
    if (!habit) throw new NotFoundException('not_found');
    return {
      today: clock.today,
      habit,
      checks: checks.map((check) => ({
        day: dbDateToDay(check.date),
        source: check.source,
      })),
      aspirations: profile?.aspirations ?? [],
    };
  }
}

import { Controller, Get } from '@nestjs/common';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { dayBounds, dbDateToDay, shiftDay } from '../daily/day.js';
import { prisma } from '../prisma/client.js';
import type { XpSourceKey } from '../progress/rules.js';
import { buildRecap, previousMonth } from '../recap/recap.js';

/** Récap du mois écoulé (src/recap) ; null s'il y a trop peu à montrer. */
@Controller('views/recap')
export class RecapViews {
  @Get()
  async month(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const { from, to } = previousMonth(clock.today);
    const [events, notes] = await Promise.all([
      prisma.xpEvent.findMany({
        where: { userId, revokedAt: null },
        select: { source: true, day: true, amount: true },
      }),
      prisma.dump.count({
        where: {
          userId,
          status: 'CONFIRMED',
          createdAt: {
            gte: dayBounds(from, clock.timeZone).start,
            lt: dayBounds(shiftDay(to, 1), clock.timeZone).start,
          },
        },
      }),
    ]);
    return {
      recap: buildRecap(
        events.map((e) => ({
          source: e.source as XpSourceKey,
          day: dbDateToDay(e.day),
          amount: e.amount,
        })),
        clock.today,
        notes,
      ),
    };
  }
}

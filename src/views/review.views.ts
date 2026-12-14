import { Controller, Get } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { shiftDay } from '../daily/day.js';
import { availableWeek, ensureReview } from '../review/service.js';

/**
 * Le bilan de la semaine (dimanche soir → lundi soir). Le premier appel l'écrit avec l'IA.
 * Écritures : /rpc/review/completeReviewAction, skipReviewAction, rescheduleTaskAction.
 */
@Controller('views/review')
export class ReviewViews {
  @Get()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async current(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const week = availableWeek(clock);
    if (!week) return { available: false as const, review: null };
    const review = await ensureReview(userId);
    return {
      available: true as const,
      today: clock.today,
      weekEnd: review ? shiftDay(review.weekStart, 6) : null,
      review,
    };
  }
}

import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { getMainCurrency } from '../modules/budget/service.js';
import { itineraryDayIndex } from '../modules/travel/status.js';
import { getTrip, getTrips, nextTrip } from '../modules/travel/service.js';
import { prisma } from '../prisma/client.js';

const idSchema = z.string().min(1).max(64);

/** Lectures du module Travel (miroir des pages /travel de fluid-web). */
@Controller('views/travel')
export class TravelViews {
  /** Liste : prochain voyage, idées (et autres voyages à venir), voyages passés. */
  @Get()
  async page(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const [trips, currency] = await Promise.all([
      getTrips(userId, clock.today),
      getMainCurrency(userId),
    ]);
    const next = nextTrip(trips);
    const summary = (trip: (typeof trips)[number]) => ({
      id: trip.id,
      title: trip.title,
      phase: trip.phase,
      period: trip.period,
      startDate: trip.startDate,
      endDate: trip.endDate,
      preparation: trip.preparation,
    });
    return {
      today: clock.today,
      currency,
      count: trips.length,
      next: next ? summary(next) : null,
      ideas: trips
        .filter(
          (trip) =>
            trip.phase === 'IDEA' ||
            (trip.phase === 'UPCOMING' && trip.id !== next?.id),
        )
        .map(summary),
      past: trips
        .filter((trip) => trip.phase === 'DONE')
        .reverse()
        .map(summary),
    };
  }

  /** Assistant « trouver une destination » : la devise des estimations. */
  @Get('new')
  async assistant(@CurrentUserId() userId: string) {
    return { currency: await getMainCurrency(userId) };
  }

  /** Un voyage complet, avec la devise principale et le livre lié. */
  @Get(':tripId')
  async trip(
    @CurrentUserId() userId: string,
    @Param('tripId', { schema: idSchema }) tripId: string,
  ) {
    const clock = await getUserClock(userId);
    const [trip, currency] = await Promise.all([
      getTrip(userId, tripId, clock.today),
      getMainCurrency(userId),
    ]);
    if (!trip) throw new NotFoundException('not_found');
    // Book est un catalogue partagé (pas de userId) : l'accès passe par le voyage, déjà filtré.
    const book = trip.bookId
      ? await prisma.book.findUnique({
          where: { id: trip.bookId },
          select: { id: true, title: true, authors: true },
        })
      : null;
    return {
      today: clock.today,
      currency,
      todayIndex: trip.startDate
        ? itineraryDayIndex(trip.startDate, trip.endDate, clock.today)
        : null,
      trip,
      book: book
        ? { id: book.id, title: book.title, author: book.authors[0] ?? null }
        : null,
    };
  }
}

import type { BriefContext, BriefSection } from '../types.js';
import { daysUntil, itineraryDayIndex, remaining } from './status.js';
import { getTrips, nextTrip } from './service.js';

/**
 * Faits Voyage du brief : avant un départ (30 jours au plus), le compte à rebours et ce qui reste
 * à préparer ; pendant le voyage, le programme du jour et les réservations du jour.
 */
export async function travelBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const trip = nextTrip(await getTrips(ctx.userId, ctx.date));
  if (!trip?.startDate) return null;
  if (trip.phase === 'ONGOING') {
    const index = itineraryDayIndex(trip.startDate, trip.endDate, ctx.date);
    const plan = trip.itinerary.find((d) => d.day === index) ?? null;
    const bookings = trip.bookings.filter((b) => b.date === ctx.date);
    return {
      module: 'TRAVEL',
      priority: 4,
      facts: {
        tripOngoing: trip.destination,
        tripDay: index,
        todayPlanTitle: plan?.title ?? null,
        todayActivities: plan
          ? plan.activities
              .map((a) => `${a.time ? `${a.time} ` : ''}${a.title}`)
              .join(', ')
          : null,
        todayBookings:
          bookings
            .map((b) => `${b.time ? `${b.time} ` : ''}${b.title}`)
            .join(', ') || null,
      },
    };
  }
  const days = daysUntil(trip.startDate, ctx.date);
  if (days > 30) return null;
  const left = remaining(trip.packing, trip.papers, trip.bookings.length);
  return {
    module: 'TRAVEL',
    priority: days <= 7 ? 3 : 1,
    facts: {
      nextTrip: trip.destination,
      daysBeforeDeparture: days,
      papersToCheck: left.papers,
      packingLeft: left.packing,
      bookingsCount: left.bookings,
    },
  };
}

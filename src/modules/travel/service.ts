import type { Prisma } from '../../generated/prisma/client.js';
import { dayToDbDate, dbDateToDay, type LocalDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import { habitScore } from '../routines/match.js';

import { preparation, tripPhase, type TripPhase } from './status.js';
import {
  checkListSchema,
  itinerarySchema,
  type CheckItem,
  type ItineraryDay,
} from './types.js';

type Db = Prisma.TransactionClient | typeof prisma;

export type TripView = {
  id: string;
  title: string;
  destination: string;
  phase: TripPhase;
  period: string | null;
  startDate: LocalDay | null;
  endDate: LocalDay | null;
  notes: string | null;
  estimateMinor: number | null;
  budgetMinor: number | null;
  savingsGoalId: string | null;
  itinerary: ItineraryDay[];
  packing: CheckItem[];
  papers: CheckItem[];
  bookId: string | null;
  journal: string | null;
  liked: string | null;
  bookings: {
    id: string;
    kind: string;
    title: string;
    date: LocalDay | null;
    time: string | null;
    reference: string | null;
  }[];
  moments: { id: string; date: LocalDay; text: string }[];
  spentMinor: number;
  preparation: number;
};

const tripSelect = {
  id: true,
  title: true,
  destination: true,
  status: true,
  period: true,
  startDate: true,
  endDate: true,
  notes: true,
  estimateMinor: true,
  budgetMinor: true,
  savingsGoalId: true,
  itinerary: true,
  packing: true,
  papers: true,
  bookId: true,
  journal: true,
  liked: true,
  bookings: {
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      kind: true,
      title: true,
      date: true,
      time: true,
      reference: true,
    },
  },
  moments: {
    orderBy: { date: 'asc' },
    select: { id: true, date: true, text: true },
  },
} satisfies Prisma.TripSelect;

type TripRow = Prisma.TripGetPayload<{ select: typeof tripSelect }>;

function toView(
  trip: TripRow,
  today: LocalDay,
  spent: Map<string, number>,
): TripView {
  const startDate = trip.startDate ? dbDateToDay(trip.startDate) : null;
  const endDate = trip.endDate ? dbDateToDay(trip.endDate) : null;
  const packing = checkListSchema.parse(trip.packing);
  const papers = checkListSchema.parse(trip.papers);
  return {
    id: trip.id,
    title: trip.title,
    destination: trip.destination,
    phase: tripPhase({ status: trip.status, startDate, endDate }, today),
    period: trip.period,
    startDate,
    endDate,
    notes: trip.notes,
    estimateMinor: trip.estimateMinor,
    budgetMinor: trip.budgetMinor,
    savingsGoalId: trip.savingsGoalId,
    itinerary: itinerarySchema.parse(trip.itinerary),
    packing,
    papers,
    bookId: trip.bookId,
    journal: trip.journal,
    liked: trip.liked,
    bookings: trip.bookings.map((b) => ({
      ...b,
      date: b.date ? dbDateToDay(b.date) : null,
    })),
    moments: trip.moments.map((m) => ({ ...m, date: dbDateToDay(m.date) })),
    spentMinor: spent.get(trip.id) ?? 0,
    preparation: preparation(packing, papers, trip.bookings.length),
  };
}

async function spentByTrip(
  userId: string,
  ids: string[],
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.expense.findMany({
    where: { userId, tripId: { in: ids } },
    select: { tripId: true, kind: true, mainMinor: true },
  });
  const map = new Map<string, number>();
  for (const r of rows)
    if (r.tripId)
      map.set(
        r.tripId,
        (map.get(r.tripId) ?? 0) +
          (r.kind === 'REFUND' ? -r.mainMinor : r.mainMinor),
      );
  return map;
}

/** Tous les voyages, avec leur phase (idée, à venir, en cours, passé). */
export async function getTrips(
  userId: string,
  today: LocalDay,
): Promise<TripView[]> {
  const trips = await prisma.trip.findMany({
    where: { userId },
    orderBy: [{ startDate: 'asc' }, { createdAt: 'desc' }],
    select: tripSelect,
  });
  const spent = await spentByTrip(
    userId,
    trips.map((t) => t.id),
  );
  return trips.map((t) => toView(t, today, spent));
}

export async function getTrip(
  userId: string,
  tripId: string,
  today: LocalDay,
): Promise<TripView | null> {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, userId },
    select: tripSelect,
  });
  if (!trip) return null;
  return toView(trip, today, await spentByTrip(userId, [trip.id]));
}

/** Prochain voyage (en cours d'abord, puis le plus proche à venir). */
export function nextTrip(trips: TripView[]): TripView | null {
  return (
    trips.find((t) => t.phase === 'ONGOING') ??
    trips
      .filter((t) => t.phase === 'UPCOMING')
      .sort((a, b) =>
        (a.startDate ?? '').localeCompare(b.startDate ?? ''),
      )[0] ??
    null
  );
}

/** Voyage en cours à une date (pour rattacher dépenses et moments forts). */
export async function tripOn(
  userId: string,
  day: LocalDay,
  db: Db = prisma,
): Promise<{ id: string } | null> {
  return db.trip.findFirst({
    where: {
      userId,
      status: 'PLANNED',
      startDate: { lte: dayToDbDate(day) },
      endDate: { gte: dayToDbDate(day) },
    },
    select: { id: true },
  });
}

/** Voyage auquel se rapporte une réservation (destination citée, sinon le prochain voyage). */
export async function matchTrip(
  userId: string,
  destination: string | null,
  today: LocalDay,
  db: Db = prisma,
): Promise<{ id: string } | null> {
  const trips = await db.trip.findMany({
    where: {
      userId,
      OR: [
        {
          status: 'PLANNED',
          OR: [{ endDate: null }, { endDate: { gte: dayToDbDate(today) } }],
        },
        { status: 'IDEA' },
      ],
    },
    orderBy: { startDate: 'asc' },
    select: { id: true, destination: true, title: true, status: true },
  });
  if (destination) {
    const best = trips
      .map((t) => ({
        t,
        score: Math.max(
          habitScore(destination, t.destination),
          habitScore(destination, t.title),
        ),
      }))
      .filter((x) => x.score >= 0.5)
      .sort((a, b) => b.score - a.score)[0];
    if (best) return { id: best.t.id };
  }
  const planned = trips.find((t) => t.status === 'PLANNED');
  return planned ? { id: planned.id } : null;
}

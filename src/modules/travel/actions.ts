import { revalidatePath } from '../../rpc/next.js';
import { z } from 'zod';

import { auth } from '../../rpc/next.js';
import { getUserClock } from '../../daily/clock.js';
import { dayToDbDate, isLocalDay } from '../../daily/day.js';
import { syncTripPauses } from '../routines/service.js';
import { prisma } from '../../prisma/client.js';
import { allowRequest } from '../../common/rate-limit.js';

import {
  freeTimeIdea,
  generateItinerary,
  generateJournal,
  generatePreparation,
  suggestDestinations,
} from './ai/travel.js';
import { itineraryDayIndex } from './status.js';
import { getTrip, getTrips } from './service.js';
import {
  BOOKING_KINDS,
  destinationSchema,
  tripInputSchema,
  type DestinationIdea,
} from './types.js';

export type TravelResult =
  | { ok: true; id?: string }
  | { ok: false; error: 'unauthorized' | 'invalid' | 'rate_limited' | 'ai' };

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

function refresh(tripId?: string) {
  revalidatePath('/');
  revalidatePath('/travel');
  if (tripId) revalidatePath(`/travel/${tripId}`);
}

const id = z.string().min(1).max(64);
const day = z.string().refine(isLocalDay);

async function enableModule(uid: string) {
  await prisma.userModule.upsert({
    where: { userId_key: { userId: uid, key: 'TRAVEL' } },
    create: { userId: uid, key: 'TRAVEL', enabled: true },
    update: {},
  });
}

/** Assistant « trouver une destination » : 3 propositions. */
export async function findDestinations(
  input: unknown,
): Promise<DestinationIdea[]> {
  const uid = await userId();
  const parsed = z
    .object({
      days: z.number().int().min(1).max(60),
      month: z.string().trim().min(1).max(40),
      budget: z.number().positive().max(1_000_000).nullable(),
      wishes: z.string().trim().max(300),
      from: z.string().trim().max(80).nullable(),
    })
    .safeParse(input);
  if (
    !uid ||
    !parsed.success ||
    !allowRequest(`travel-ideas:${uid}`, 6, 10 * 60_000)
  )
    return [];
  await enableModule(uid);
  const clock = await getUserClock(uid);
  return suggestDestinations(
    uid,
    parsed.data,
    await getTrips(uid, clock.today),
  );
}

/** Choisir une proposition : le voyage est créé (idée, avec son estimation). */
export async function chooseDestination(input: unknown): Promise<TravelResult> {
  const uid = await userId();
  const parsed = destinationSchema
    .extend({ period: z.string().max(80).nullable() })
    .safeParse(input);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const d = parsed.data;
  const trip = await prisma.trip.create({
    data: {
      userId: uid,
      title: d.destination,
      destination: `${d.destination}${d.country ? `, ${d.country}` : ''}`,
      status: 'IDEA',
      period: d.period ?? d.bestPeriod,
      notes: d.reason,
      estimateMinor: Math.round(((d.budgetMin + d.budgetMax) / 2) * 100),
    },
    select: { id: true },
  });
  refresh();
  return { ok: true, id: trip.id };
}

/** Son propre voyage : créé de zéro, ou modifié (`tripId`), qu'il vienne de l'assistant ou non. */
export async function saveTripAction(
  input: unknown,
  tripId: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  const parsed = tripInputSchema.safeParse(input);
  const parsedId = id.nullable().safeParse(tripId ?? null);
  if (!uid || !parsed.success || !parsedId.success)
    return { ok: false, error: 'invalid' };
  const t = parsed.data;
  const data = {
    title: t.title,
    status: t.startDate ? ('PLANNED' as const) : ('IDEA' as const),
    startDate: t.startDate ? dayToDbDate(t.startDate) : null,
    endDate: t.endDate ? dayToDbDate(t.endDate) : null,
    // Avec des dates, la période ne sert plus : on garde celle qui existait.
    ...(t.startDate ? {} : { period: t.period || null }),
    budgetMinor: t.budget ? Math.round(t.budget * 100) : null,
    notes: t.notes || null,
  };

  if (!parsedId.data) {
    await enableModule(uid);
    const trip = await prisma.trip.create({
      data: { ...data, userId: uid, destination: t.title },
      select: { id: true },
    });
    refresh();
    return { ok: true, id: trip.id };
  }

  const before = await prisma.trip.findFirst({
    where: { id: parsedId.data, userId: uid },
    select: { id: true, title: true },
  });
  if (!before) return { ok: false, error: 'invalid' };
  await prisma.trip.update({
    where: { id: before.id },
    // « Lisbonne » garde sa destination précise (« Lisbonne, Portugal ») tant que le nom ne change pas.
    data: {
      ...data,
      ...(t.title === before.title ? {} : { destination: t.title }),
    },
  });
  await followTrip(uid, before.id, t.startDate, t.endDate);
  refresh(before.id);
  return { ok: true, id: before.id };
}

/** Dates et budget : un voyage daté devient « prévu ». */
export async function updateTrip(
  tripId: unknown,
  input: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  const parsedId = id.safeParse(tripId);
  const parsed = z
    .object({
      startDate: day.nullable(),
      endDate: day.nullable(),
      budget: z.number().positive().max(1_000_000).nullable(),
      liked: z.string().trim().max(500).nullable().optional(),
    })
    .safeParse(input);
  if (!uid || !parsedId.success || !parsed.success)
    return { ok: false, error: 'invalid' };
  const { startDate, endDate, budget, liked } = parsed.data;
  if (startDate && endDate && endDate < startDate)
    return { ok: false, error: 'invalid' };
  const { count } = await prisma.trip.updateMany({
    where: { id: parsedId.data, userId: uid },
    data: {
      startDate: startDate ? dayToDbDate(startDate) : null,
      endDate: endDate
        ? dayToDbDate(endDate)
        : startDate
          ? dayToDbDate(startDate)
          : null,
      status: startDate ? 'PLANNED' : 'IDEA',
      budgetMinor: budget ? Math.round(budget * 100) : null,
      ...(liked !== undefined ? { liked: liked || null } : {}),
    },
  });
  if (count === 1) await followTrip(uid, parsedId.data, startDate, endDate);
  refresh(parsedId.data);
  return { ok: true };
}

/** Habitudes en pause pour ce voyage : la pause suit ses dates (ou s'arrête). */
async function followTrip(
  uid: string,
  tripId: string,
  from: string | null,
  to: string | null,
) {
  const { today } = await getUserClock(uid);
  await syncTripPauses(
    uid,
    tripId,
    from ? { from, to: to ?? from } : null,
    today,
  );
}

export async function deleteTrip(tripId: unknown): Promise<TravelResult> {
  const uid = await userId();
  const parsed = id.safeParse(tripId);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const { count } = await prisma.trip.deleteMany({
    where: { id: parsed.data, userId: uid },
  });
  if (count === 1) await followTrip(uid, parsed.data, null, null);
  refresh();
  return { ok: true };
}

async function owned(uid: string, tripId: unknown) {
  const parsed = id.safeParse(tripId);
  if (!parsed.success) return null;
  const clock = await getUserClock(uid);
  return getTrip(uid, parsed.data, clock.today);
}

/** Itinéraire (création ou ajustement en langage naturel). */
export async function itineraryAction(
  tripId: unknown,
  instruction: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  if (!allowRequest(`travel-ai:${uid}`, 8, 10 * 60_000))
    return { ok: false, error: 'rate_limited' };
  const trip = await owned(uid, tripId);
  const parsed = z
    .string()
    .trim()
    .max(300)
    .nullable()
    .safeParse(instruction ?? null);
  if (!trip || !parsed.success) return { ok: false, error: 'invalid' };
  const days = await generateItinerary(uid, trip, parsed.data || null);
  if (!days) return { ok: false, error: 'ai' };
  await prisma.trip.update({
    where: { id: trip.id },
    data: { itinerary: days },
  });
  refresh(trip.id);
  return { ok: true };
}

/** Checklist bagages + papiers + livre lié à la destination. */
export async function preparationAction(
  tripId: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  if (!allowRequest(`travel-ai:${uid}`, 8, 10 * 60_000))
    return { ok: false, error: 'rate_limited' };
  const trip = await owned(uid, tripId);
  if (!trip) return { ok: false, error: 'invalid' };
  const prep = await generatePreparation(uid, trip);
  if (!prep) return { ok: false, error: 'ai' };
  await prisma.trip.update({ where: { id: trip.id }, data: prep });
  refresh(trip.id);
  return { ok: true };
}

/** Cocher un élément de la checklist ou des papiers. */
export async function toggleCheck(
  tripId: unknown,
  list: unknown,
  itemId: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  const parsedList = z.enum(['packing', 'papers']).safeParse(list);
  const parsedItem = id.safeParse(itemId);
  if (!uid || !parsedList.success || !parsedItem.success)
    return { ok: false, error: 'invalid' };
  const trip = await owned(uid, tripId);
  if (!trip) return { ok: false, error: 'invalid' };
  const items = trip[parsedList.data].map((i) =>
    i.id === parsedItem.data ? { ...i, checked: !i.checked } : i,
  );
  await prisma.trip.update({
    where: { id: trip.id },
    data: { [parsedList.data]: items },
  });
  refresh(trip.id);
  return { ok: true };
}

const bookingSchema = z.object({
  kind: z.enum(BOOKING_KINDS),
  title: z.string().trim().min(1).max(120),
  date: day.nullable(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
  reference: z.string().trim().max(60).nullable(),
});

export async function addBookingAction(
  tripId: unknown,
  input: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  const parsed = bookingSchema.safeParse(input);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const trip = await owned(uid, tripId);
  if (!trip) return { ok: false, error: 'invalid' };
  await prisma.tripBooking.create({
    data: {
      tripId: trip.id,
      ...parsed.data,
      date: parsed.data.date ? dayToDbDate(parsed.data.date) : null,
      reference: parsed.data.reference || null,
    },
  });
  refresh(trip.id);
  return { ok: true };
}

export async function deleteBooking(
  tripId: unknown,
  bookingId: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  const parsedBooking = id.safeParse(bookingId);
  if (!uid || !parsedBooking.success) return { ok: false, error: 'invalid' };
  const trip = await owned(uid, tripId);
  if (!trip) return { ok: false, error: 'invalid' };
  await prisma.tripBooking.deleteMany({
    where: { id: parsedBooking.data, tripId: trip.id },
  });
  refresh(trip.id);
  return { ok: true };
}

export async function addMoment(
  tripId: unknown,
  text: unknown,
): Promise<TravelResult> {
  const uid = await userId();
  const parsed = z.string().trim().min(1).max(500).safeParse(text);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const trip = await owned(uid, tripId);
  if (!trip) return { ok: false, error: 'invalid' };
  const clock = await getUserClock(uid);
  await prisma.tripMoment.create({
    data: {
      tripId: trip.id,
      date: dayToDbDate(clock.today),
      text: parsed.data,
    },
  });
  refresh(trip.id);
  return { ok: true };
}

/** Carnet de voyage (à partir des moments forts). */
export async function journalAction(tripId: unknown): Promise<TravelResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  if (!allowRequest(`travel-ai:${uid}`, 8, 10 * 60_000))
    return { ok: false, error: 'rate_limited' };
  const trip = await owned(uid, tripId);
  if (!trip) return { ok: false, error: 'invalid' };
  const journal = await generateJournal(uid, trip);
  if (!journal) return { ok: false, error: 'ai' };
  await prisma.trip.update({ where: { id: trip.id }, data: { journal } });
  refresh(trip.id);
  return { ok: true };
}

/** Budget du voyage relié à un objectif d'épargne (créé s'il n'existe pas). */
export async function linkSavings(tripId: unknown): Promise<TravelResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  const trip = await owned(uid, tripId);
  if (!trip || !(trip.budgetMinor || trip.estimateMinor))
    return { ok: false, error: 'invalid' };
  if (trip.savingsGoalId) return { ok: true };
  const goal = await prisma.savingsGoal.create({
    data: {
      userId: uid,
      name: trip.title,
      targetMinor: trip.budgetMinor ?? trip.estimateMinor ?? 0,
      tripId: trip.id,
      deadline: trip.startDate ? dayToDbDate(trip.startDate) : null,
    },
    select: { id: true },
  });
  await prisma.trip.update({
    where: { id: trip.id },
    data: { savingsGoalId: goal.id },
  });
  refresh(trip.id);
  revalidatePath('/budget');
  return { ok: true };
}

/** « J'ai 2 h devant moi, je fais quoi ? » */
export async function freeTimeAction(
  tripId: unknown,
  hours: unknown,
): Promise<string | null> {
  const uid = await userId();
  const parsedHours = z.number().min(0.5).max(12).safeParse(hours);
  if (
    !uid ||
    !parsedHours.success ||
    !allowRequest(`travel-free:${uid}`, 10, 10 * 60_000)
  )
    return null;
  const trip = await owned(uid, tripId);
  if (!trip?.startDate) return null;
  const clock = await getUserClock(uid);
  return freeTimeIdea(
    uid,
    trip,
    parsedHours.data,
    itineraryDayIndex(trip.startDate, trip.endDate, clock.today),
  );
}

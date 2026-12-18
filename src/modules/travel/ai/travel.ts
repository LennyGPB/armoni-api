import { generateText, Output } from 'ai';
import { z } from 'zod';

import { recordAiCall } from '../../../ai/calls.js';
import { aiModel } from '../../../ai/ai.js';
import { env } from '../../../config/env.js';
import { getUserContext } from '../../../ai/context.js';
import { classifyAiError } from '../../../ai/ai.js';
import { summarizeUsage } from '../../../ai/ai.js';
import { getMainCurrency } from '../../budget/service.js';
import { resolveBook } from '../../reading/catalog/index.js';

import { tripLength } from '../status.js';
import type { TripView } from '../service.js';
import {
  destinationSchema,
  itineraryDaySchema,
  PACKING_CATEGORIES,
  type DestinationIdea,
  type ItineraryDay,
} from '../types.js';

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;

/** Appel structuré commun (coût suivi dans `AiCall`), null en cas d'échec. */
async function ask<T extends z.ZodType>(
  userId: string,
  schema: T,
  instructions: string,
  prompt: string,
  maxOutputTokens = 3000,
): Promise<z.infer<T> | null> {
  const started = performance.now();
  try {
    const result = await generateText({
      model: aiModel(),
      instructions,
      prompt,
      output: Output.object({ schema }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens,
      maxRetries: 1,
      timeout: 90_000,
    });
    await recordAiCall({
      userId,
      kind: 'TRAVEL',
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
    });
    return result.output as z.infer<T>;
  } catch (error) {
    await recordAiCall({
      userId,
      kind: 'TRAVEL',
      error: classifyAiError(error),
    });
    return null;
  }
}

/** Ce que l'utilisateur a aimé lors de ses voyages passés (pour mieux viser). */
async function pastLikes(trips: TripView[]): Promise<string> {
  return (
    trips
      .filter((t) => t.phase === 'DONE' && t.liked)
      .map((t) => `${t.destination}: ${t.liked}`)
      .join('; ') || 'nothing yet'
  );
}

/** « Je veux partir 5 jours en mars avec 800 € » → 3 destinations (estimations indicatives). */
export async function suggestDestinations(
  userId: string,
  wish: {
    days: number;
    month: string;
    budget: number | null;
    wishes: string;
    from: string | null;
  },
  trips: TripView[],
): Promise<DestinationIdea[]> {
  const [context, currency] = await Promise.all([
    getUserContext(userId),
    getMainCurrency(userId),
  ]);
  const output = await ask(
    userId,
    z.object({ ideas: z.array(destinationSchema) }),
    `You suggest exactly 3 travel destinations for FLUID, a "second brain" app, fitting the user's travel style, interests and wish.
Each: destination (city or region) and country, a personal reason (ONE sentence, 20 words at most), the best period (2 to 4 words, no sentence), an INDICATIVE total budget range per person in ${currency} (whole numbers, realistic, including travel from their country), exactly 3 highlights (2 to 5 words each).
Write in ${LANGUAGE[context.locale]}. Avoid destinations they already visited.`,
    `User profile:\n${context.profileText}\n\nPast trips and what they liked: ${await pastLikes(trips)}\n\nWish: ${wish.days} days, ${wish.month}, budget ${wish.budget ? `${wish.budget} ${currency}` : 'not set'}, departing from ${wish.from ?? 'their home country'}. Wants: ${wish.wishes || 'not said'}.`,
  );
  return output?.ideas.slice(0, 3) ?? [];
}

/** Itinéraire jour par jour, ou son ajustement en langage naturel. */
export async function generateItinerary(
  userId: string,
  trip: TripView,
  instruction: string | null,
): Promise<ItineraryDay[] | null> {
  const context = await getUserContext(userId);
  const days = trip.startDate ? tripLength(trip.startDate, trip.endDate) : 5;
  const output = await ask(
    userId,
    z.object({ days: z.array(itineraryDaySchema) }),
    `You plan a day-by-day travel itinerary for FLUID, a "second brain" app: ${days} days in ${trip.destination}.
Each day: a short title and 2 to 4 activities (time like "09:00" or null, title, one-sentence description) adapted to the user's style and pace; a calm day off in the middle of a long trip. Day 1 = arrival, last day = departure. Real places only. Write in ${LANGUAGE[context.locale]}.`,
    `User profile:\n${context.profileText}
${trip.itinerary.length ? `\nCurrent itinerary (keep it unless asked otherwise): ${JSON.stringify(trip.itinerary.map((d) => ({ day: d.day, title: d.title, activities: d.activities.map((a) => a.title) })))}` : ''}
${trip.bookings.length ? `\nBookings: ${trip.bookings.map((b) => `${b.title}${b.date ? ` (${b.date})` : ''}`).join('; ')}` : ''}
${instruction ? `\nThe user asks: "${instruction}"` : ''}`,
    6000,
  );
  return output
    ? output.days.filter((d) => d.day >= 1 && d.day <= days).slice(0, days)
    : null;
}

/** Checklist bagages, papiers à vérifier, et un livre lié à la destination (vérifié dans le catalogue). */
export async function generatePreparation(userId: string, trip: TripView) {
  const context = await getUserContext(userId);
  const output = await ask(
    userId,
    z.object({
      packing: z.array(
        z.object({ label: z.string(), category: z.enum(PACKING_CATEGORIES) }),
      ),
      papers: z
        .array(z.string())
        .describe(
          'Documents to check: passport, visa, insurance, driving licence… as items to verify, never as a guarantee.',
        ),
      book: z
        .object({ title: z.string(), author: z.string() })
        .nullable()
        .describe(
          'One well-known book linked to the destination, to read before leaving.',
        ),
    }),
    `You prepare a trip for FLUID, a "second brain" app: a packing checklist (15 to 30 items) adapted to the destination, season, length and activities, and a list of documents to check. Never claim entry requirements are certain. Write in ${LANGUAGE[context.locale]}.`,
    `Trip: ${trip.destination}, ${trip.startDate ?? trip.period ?? 'dates not set'}${trip.endDate ? ` → ${trip.endDate}` : ''}. Activities: ${
      trip.itinerary
        .flatMap((d) => d.activities.map((a) => a.title))
        .slice(0, 20)
        .join(', ') || 'not planned yet'
    }.\nUser profile:\n${context.profileText}`,
  );
  if (!output) return null;
  let bookId: string | null = null;
  if (output.book) {
    const book = await resolveBook(
      { title: output.book.title, author: output.book.author },
      { locale: context.locale, create: true },
    ).catch(() => null);
    bookId = book?.id ?? null;
  }
  const id = () => Math.random().toString(36).slice(2, 10);
  return {
    packing: output.packing.slice(0, 40).map((p) => ({
      id: id(),
      label: p.label.slice(0, 120),
      category: p.category,
      checked: false,
    })),
    papers: output.papers.slice(0, 10).map((label) => ({
      id: id(),
      label: label.slice(0, 120),
      category: 'documents' as const,
      checked: false,
    })),
    bookId,
  };
}

/** Carnet de voyage : court, dans le ton de l'utilisateur, uniquement à partir des notes et moments. */
export async function generateJournal(
  userId: string,
  trip: TripView,
): Promise<string | null> {
  if (trip.moments.length === 0) return null;
  const context = await getUserContext(userId);
  const output = await ask(
    userId,
    z.object({ journal: z.string() }),
    `You write a short travel journal (120 to 200 words) for FLUID, a "second brain" app, in ${LANGUAGE[context.locale]}, in the user's tone.
Use ONLY the moments and facts given: never invent a place, a person, an event or a feeling that is not in them. Chronological, warm, simple.`,
    `Trip: ${trip.destination} (${trip.startDate ?? ''} → ${trip.endDate ?? ''}).\nMoments:\n${trip.moments.map((m) => `- ${m.date}: ${m.text}`).join('\n')}\nItinerary titles: ${trip.itinerary.map((d) => d.title).join('; ')}`,
  );
  return output?.journal.trim().slice(0, 2000) ?? null;
}

/** « J'ai 2 h devant moi, je fais quoi ? » : une suggestion tirée de l'itinéraire. */
export async function freeTimeIdea(
  userId: string,
  trip: TripView,
  hours: number,
  dayIndex: number | null,
): Promise<string | null> {
  const context = await getUserContext(userId);
  const output = await ask(
    userId,
    z.object({ idea: z.string() }),
    `You suggest ONE thing to do now during a trip, for FLUID, a "second brain" app: 1 or 2 sentences in ${LANGUAGE[context.locale]}. Prefer something from the itinerary not done yet, or close to today's plan. Real places only.`,
    `Destination: ${trip.destination}. Free time: ${hours} h. Today: day ${dayIndex ?? '?'}.\nItinerary: ${JSON.stringify(trip.itinerary)}\nUser profile:\n${context.profileText}`,
    500,
  );
  return output?.idea.trim() ?? null;
}

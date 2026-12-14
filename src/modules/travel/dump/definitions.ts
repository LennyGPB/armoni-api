import { z } from 'zod';

import {
  dateRefSchema,
  isValidLocalDate,
  localTodayString,
  resolveDateRef,
} from '../../../dump/dates.js';

import { BOOKING_KINDS } from '../types.js';

/** Outils du dump propres au module Voyage (partie partagée client / serveur). */

export const TRAVEL_TOOL_NAMES = [
  'saveTripIdea',
  'addBooking',
  'addTripMoment',
] as const;
export type TravelToolName = (typeof TRAVEL_TOOL_NAMES)[number];

export const travelToolInputSchemas = {
  saveTripIdea: z.object({
    destination: z
      .string()
      .describe('Place to visit: city, country or region.'),
    period: z
      .string()
      .nullish()
      .describe(
        'When the user would like to go, as said: "cet été", "en mai". Null if not said.',
      ),
    notes: z
      .string()
      .nullish()
      .describe('Anything else said about the trip. Null if nothing.'),
  }),
  addBooking: z.object({
    destination: z
      .string()
      .nullish()
      .describe('The trip it belongs to (destination), if said.'),
    kind: z.enum(['flight', 'lodging', 'activity', 'transport', 'other']),
    title: z
      .string()
      .describe(
        'Short: "Vol Paris → Kyoto", "Hôtel Gion", "Cours de cuisine".',
      ),
    when: dateRefSchema
      .nullish()
      .describe('Date of the flight / check-in / activity, if said (future).'),
    time: z.string().nullish().describe('Time "HH:MM" if said.'),
    reference: z.string().nullish().describe('Booking reference if said.'),
  }),
  addTripMoment: z.object({
    text: z.string().describe("The moment, in the user's words, short."),
    when: dateRefSchema.nullish().describe('When it happened, if said.'),
  }),
};

export const TRAVEL_TOOL_DESCRIPTIONS: Record<TravelToolName, string> = {
  saveTripIdea:
    'A destination the user would like to visit someday or is planning (an idea, no booking).',
  addBooking:
    'A travel booking the user MADE: flight, hotel, activity, train… ("j\'ai réservé le vol pour Kyoto le 12 mars").',
  addTripMoment:
    'A highlight of the user\'s CURRENT trip ("le temple ce matin était incroyable"). Not for planning.',
};

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value ? value : null));
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidLocalDate, 'invalid_date');

export const travelArgsSchemas = {
  saveTripIdea: z.object({
    destination: text(120),
    period: optionalText(120),
    notes: optionalText(1000),
  }),
  addBooking: z.object({
    destination: optionalText(120),
    kind: z.enum(BOOKING_KINDS),
    title: text(120),
    date: localDate.nullable(),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable(),
    reference: optionalText(60),
    /** Voyage retrouvé par le serveur (null : rangé dans le prochain voyage, ou ignoré). */
    tripId: z.string().max(40).nullable().default(null),
  }),
  addTripMoment: z.object({
    text: text(500),
    date: localDate,
    tripId: z.string().max(40).nullable().default(null),
  }),
} as const;

export function normalizeTravelCall(
  tool: TravelToolName,
  input: unknown,
  ctx: { now: Date; timeZone: string },
): { tool: TravelToolName; args: Record<string, unknown> } | null {
  switch (tool) {
    case 'saveTripIdea': {
      const parsed = travelToolInputSchemas.saveTripIdea.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          destination: parsed.data.destination,
          period: parsed.data.period ?? null,
          notes: parsed.data.notes ?? null,
        },
      };
    }
    case 'addBooking': {
      const parsed = travelToolInputSchemas.addBooking.safeParse(input);
      if (!parsed.success) return null;
      const time =
        parsed.data.time &&
        /^([01]?\d|2[0-3])[:h]([0-5]\d)$/.test(parsed.data.time)
          ? parsed.data.time.replace(/^(\d)[:h]/, '0$1:').replace('h', ':')
          : null;
      return {
        tool,
        args: {
          destination: parsed.data.destination ?? null,
          kind: parsed.data.kind.toUpperCase(),
          title: parsed.data.title,
          date:
            resolveDateRef(parsed.data.when, { ...ctx, direction: 'future' })
              ?.date ?? null,
          time: time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : null,
          reference: parsed.data.reference ?? null,
          tripId: null,
        },
      };
    }
    case 'addTripMoment': {
      const parsed = travelToolInputSchemas.addTripMoment.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          text: parsed.data.text,
          date:
            resolveDateRef(parsed.data.when, { ...ctx, direction: 'past' })
              ?.date ?? localTodayString(ctx.now, ctx.timeZone),
          tripId: null,
        },
      };
    }
  }
}

import { z } from 'zod';

import { isLocalDay } from '../../daily/day.js';

/** Module Voyage : formats partagés client / serveur. */

export const BOOKING_KINDS = [
  'FLIGHT',
  'LODGING',
  'ACTIVITY',
  'TRANSPORT',
  'OTHER',
] as const;
export type BookingKindKey = (typeof BOOKING_KINDS)[number];

export const PACKING_CATEGORIES = [
  'clothes',
  'toiletries',
  'tech',
  'health',
  'documents',
  'gear',
  'other',
] as const;

export const activitySchema = z.object({
  time: z.string().max(20).nullable(),
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(300),
});

export const itineraryDaySchema = z.object({
  /** 1 = premier jour du voyage. */
  day: z.number().int().min(1).max(60),
  title: z.string().trim().min(1).max(100),
  /** Journée off (repos), demandée par l'utilisateur ou proposée au milieu d'un long voyage. */
  off: z.boolean().default(false),
  activities: z.array(activitySchema).max(8),
});
export type ItineraryDay = z.infer<typeof itineraryDaySchema>;
export const itinerarySchema = z.array(itineraryDaySchema).max(60).catch([]);

export const checkItemSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(1).max(120),
  category: z.enum(PACKING_CATEGORIES).default('other'),
  checked: z.boolean().default(false),
});
export type CheckItem = z.infer<typeof checkItemSchema>;
export const checkListSchema = z.array(checkItemSchema).max(120).catch([]);

/** Proposition de destination de l'assistant. */
export const destinationSchema = z.object({
  destination: z.string().trim().min(1).max(80),
  country: z.string().trim().max(60),
  reason: z.string().trim().max(400),
  bestPeriod: z.string().trim().max(80),
  /** Estimation indicative (devise principale, unités entières). */
  budgetMin: z.number().nonnegative().max(1_000_000),
  budgetMax: z.number().nonnegative().max(1_000_000),
  highlights: z.array(z.string().trim().max(80)).max(5),
});
export type DestinationIdea = z.infer<typeof destinationSchema>;

const tripDay = z.string().refine(isLocalDay).nullable();

/** Voyage saisi par l'utilisateur (création ou modification). Le retour vaut le départ s'il manque. */
export const tripInputSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    startDate: tripDay,
    endDate: tripDay,
    /** Sans dates : « en mars », « cet été »… */
    period: z.string().trim().max(80).nullable(),
    budget: z.number().positive().max(1_000_000).nullable(),
    notes: z.string().trim().max(400).nullable(),
  })
  .refine((t) => !t.endDate || (t.startDate && t.endDate >= t.startDate))
  .transform((t) => ({ ...t, endDate: t.endDate ?? t.startDate }));

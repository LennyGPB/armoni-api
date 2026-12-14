import { z } from 'zod';

import {
  dateRefSchema,
  isValidLocalDate,
  localTodayString,
  resolveDateRef,
} from '../../../dump/dates.js';

import { HABIT_FREQUENCIES, HABIT_MOMENTS } from '../types.js';

/**
 * Outils du dump propres au module Routines (partie partagée client / serveur) :
 * schémas vus par l'IA, arguments normalisés, normalisation pure.
 * L'exécution (base de données) est dans `./execute.ts` (serveur).
 */

export const ROUTINES_TOOL_NAMES = ['checkHabit', 'createHabit'] as const;
export type RoutinesToolName = (typeof ROUTINES_TOOL_NAMES)[number];

const WEEKDAY_NAMES = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;

// ─── Schémas vus par l'IA (champs facultatifs : « nullish ») ─

export const routinesToolInputSchemas = {
  checkHabit: z.object({
    habit: z
      .string()
      .describe(
        'The habit done, as the user said it, short: "méditation", "lecture", "sport", "vitamines".',
      ),
    when: dateRefSchema
      .nullish()
      .describe('When it was done. Null if not said.'),
  }),
  createHabit: z.object({
    name: z
      .string()
      .describe(
        'Short habit name, as a verb + object: "Méditer", "Lire 10 pages", "Boire 2 L d\'eau".',
      ),
    frequency: z
      .enum(['daily', 'times_per_week', 'weekdays'])
      .describe(
        '"tous les jours" → daily; "3 fois par semaine" → times_per_week; "lundi et jeudi" → weekdays.',
      ),
    timesPerWeek: z.number().nullish().describe('For times_per_week only.'),
    weekdays: z
      .array(z.enum(WEEKDAY_NAMES))
      .nullish()
      .describe('For weekdays only.'),
    moment: z
      .enum(['morning', 'afternoon', 'evening'])
      .nullish()
      .describe(
        'Time of day if said (« le matin » → morning). Null otherwise.',
      ),
    minutes: z
      .number()
      .nullish()
      .describe('Target duration in minutes if said. Null otherwise.'),
  }),
};

export const ROUTINES_TOOL_DESCRIPTIONS: Record<RoutinesToolName, string> = {
  checkHabit:
    'A recurring personal habit DONE (meditation, reading session for their reading habit, sport for their sport habit, journaling, vitamins, drinking water…). Use the habit name the user would use; the server finds the matching habit.',
  createHabit:
    'The user wants to START a new recurring habit ("je veux méditer 10 minutes tous les matins", "je vais courir 3 fois par semaine"). Not for something done once, and not for a change of daily rhythm or wake-up time ("je me lève à 5h maintenant" → suggestProfileUpdate only).',
};

// ─── Arguments normalisés (vus et modifiés par l'utilisateur) ─

const text = (max: number) => z.string().trim().min(1).max(max);
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidLocalDate, 'invalid_date');

export const routinesArgsSchemas = {
  checkHabit: z.object({
    habit: text(120),
    date: localDate,
    /** Habitude retrouvée par le serveur (null : à choisir ou à créer). */
    habitId: z.string().max(64).nullable().default(null),
    /** Plusieurs habitudes possibles : l'utilisateur choisit. */
    candidates: z
      .array(z.object({ id: z.string().max(64), name: z.string().max(80) }))
      .max(4)
      .default([]),
    /** Aucune habitude ne correspond : elle sera créée (tous les jours) avec ce nom. */
    create: z.boolean().default(false),
  }),
  createHabit: z
    .object({
      name: text(80),
      frequency: z.enum(HABIT_FREQUENCIES),
      timesPerWeek: z.number().int().min(1).max(6).nullable(),
      weekdays: z.array(z.number().int().min(1).max(7)).max(7),
      moment: z.enum(HABIT_MOMENTS).nullable(),
      minutes: z.number().int().min(1).max(240).nullable(),
    })
    .superRefine((args, ctx) => {
      if (args.frequency === 'WEEKLY' && args.timesPerWeek === null)
        ctx.addIssue({
          code: 'custom',
          path: ['timesPerWeek'],
          message: 'required',
        });
      if (args.frequency === 'WEEKDAYS' && args.weekdays.length === 0)
        ctx.addIssue({
          code: 'custom',
          path: ['weekdays'],
          message: 'required',
        });
    }),
} as const;

export type RoutinesArgs<T extends RoutinesToolName> = z.output<
  (typeof routinesArgsSchemas)[T]
>;

// ─── Normalisation (pure) ────────────────────────────────────

type NormalizeContext = { now: Date; timeZone: string };

const FREQUENCY = {
  daily: 'DAILY',
  times_per_week: 'WEEKLY',
  weekdays: 'WEEKDAYS',
} as const;
const MOMENT = {
  morning: 'MORNING',
  afternoon: 'AFTERNOON',
  evening: 'EVENING',
} as const;

/** Appel brut de l'IA → arguments candidats (validés ensuite par le schéma du cœur du dump). */
export function normalizeRoutinesCall(
  tool: RoutinesToolName,
  input: unknown,
  ctx: NormalizeContext,
): { tool: RoutinesToolName; args: Record<string, unknown> } | null {
  switch (tool) {
    case 'checkHabit': {
      const parsed = routinesToolInputSchemas.checkHabit.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          habit: parsed.data.habit,
          date:
            resolveDateRef(parsed.data.when, { ...ctx, direction: 'past' })
              ?.date ?? localTodayString(ctx.now, ctx.timeZone),
          habitId: null,
          candidates: [],
          create: false,
        },
      };
    }
    case 'createHabit': {
      const parsed = routinesToolInputSchemas.createHabit.safeParse(input);
      if (!parsed.success) return null;
      const d = parsed.data;
      const weekdays = [
        ...new Set(
          (d.weekdays ?? []).map((day) => WEEKDAY_NAMES.indexOf(day) + 1),
        ),
      ]
        .filter((day) => day >= 1)
        .sort();
      let frequency: (typeof HABIT_FREQUENCIES)[number] =
        FREQUENCY[d.frequency];
      const times =
        d.timesPerWeek && Number.isFinite(d.timesPerWeek)
          ? Math.min(6, Math.max(1, Math.round(d.timesPerWeek)))
          : null;
      // Incohérences : on retombe sur « tous les jours » plutôt que de perdre l'habitude.
      if (frequency === 'WEEKLY' && times === null) frequency = 'DAILY';
      if (frequency === 'WEEKDAYS' && weekdays.length === 0)
        frequency = 'DAILY';
      const minutes =
        d.minutes && Number.isFinite(d.minutes) && d.minutes > 0
          ? Math.min(240, Math.round(d.minutes))
          : null;
      return {
        tool,
        args: {
          name: d.name.trim().slice(0, 80),
          frequency,
          timesPerWeek: frequency === 'WEEKLY' ? times : null,
          weekdays: frequency === 'WEEKDAYS' ? weekdays : [],
          moment: d.moment ? MOMENT[d.moment] : null,
          minutes,
        },
      };
    }
  }
}

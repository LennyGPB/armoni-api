import { z } from 'zod';

import {
  dateRefSchema,
  isValidLocalDate,
  localTodayString,
  resolveDateRef,
} from '../../../dump/dates.js';

import { nightDuration, shiftTime, SLEEP_FACTORS } from '../rhythm.js';

/** Outils du dump du module Sommeil. */
export const SLEEP_TOOL_NAMES = ['logSleep'] as const;
export type SleepToolName = (typeof SLEEP_TOOL_NAMES)[number];

export const sleepToolInputSchemas = {
  logSleep: z.object({
    bedTime: z
      .string()
      .nullish()
      .describe(
        'When they went to bed or fell asleep, 24h "HH:mm": "couché 1h" → "01:00", "couché à 11h" → "23:00". Null if not said.',
      ),
    wakeTime: z
      .string()
      .nullish()
      .describe('When they woke up, "HH:mm". Null if not said.'),
    hours: z
      .number()
      .nullish()
      .describe('Hours slept, only if said as a duration: "dormi 6h" → 6.'),
    quality: z
      .enum(['bad', 'average', 'good'])
      .nullish()
      .describe(
        'Only if said: "mal dormi" → bad, "dormi comme un bébé" → good.',
      ),
    factors: z
      .array(z.enum(SLEEP_FACTORS))
      .nullish()
      .describe('What happened the evening before, only if said.'),
    when: dateRefSchema
      .nullish()
      .describe('The day they WOKE UP. Null for last night.'),
  }),
};

export const SLEEP_TOOL_DESCRIPTIONS: Record<SleepToolName, string> = {
  logSleep:
    'A night of sleep: "couché 1h, levé 7h30, mal dormi", "dormi 6h", "nuit pourrie à cause du café". One call per night.',
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const sleepArgsSchemas = {
  logSleep: z
    .object({
      date: z.string().refine(isValidLocalDate, 'invalid_date'),
      bedTime: time.nullable(),
      wakeTime: time.nullable(),
      durationMin: z.number().int().min(30).max(960).nullable(),
      quality: z.number().int().min(1).max(3).nullable(),
      factors: z.array(z.enum(SLEEP_FACTORS)).max(SLEEP_FACTORS.length),
    })
    // Les deux heures connues : la durée en découle (aussi après une correction).
    .transform((night) =>
      night.bedTime && night.wakeTime
        ? {
            ...night,
            durationMin: nightDuration(night.bedTime, night.wakeTime),
          }
        : night,
    )
    .refine((night) => night.durationMin !== null || night.quality !== null, {
      message: 'empty_night',
    }),
} as const;

/** « 7h30 », « 7:30 », « 07:30 » → « 07:30 ». */
function cleanTime(value: string | null | undefined): string | null {
  const match = /^(\d{1,2})\s*[:h]\s*(\d{2})?$/.exec(value?.trim() ?? '');
  if (!match) return null;
  const clean = `${match[1].padStart(2, '0')}:${match[2] ?? '00'}`;
  return time.safeParse(clean).success ? clean : null;
}

const QUALITY = { bad: 1, average: 2, good: 3 } as const;

export function normalizeSleepCall(
  tool: SleepToolName,
  input: unknown,
  ctx: { now: Date; timeZone: string },
): { tool: SleepToolName; args: Record<string, unknown> } | null {
  const parsed = sleepToolInputSchemas.logSleep.safeParse(input);
  if (!parsed.success) return null;
  const { hours, quality, factors, when } = parsed.data;
  let bedTime = cleanTime(parsed.data.bedTime);
  let wakeTime = cleanTime(parsed.data.wakeTime);
  const said =
    hours && hours >= 0.5 && hours <= 16 ? Math.round(hours * 60) : null;
  // Une heure et une durée dites : l'autre heure s'en déduit.
  if (said && bedTime && !wakeTime) wakeTime = shiftTime(bedTime, said);
  else if (said && wakeTime && !bedTime) bedTime = shiftTime(wakeTime, -said);
  return {
    tool,
    args: {
      date:
        resolveDateRef(when, { ...ctx, direction: 'past' })?.date ??
        localTodayString(ctx.now, ctx.timeZone),
      bedTime,
      wakeTime,
      durationMin: said,
      quality: quality ? QUALITY[quality] : null,
      factors: [...new Set(factors ?? [])],
    },
  };
}

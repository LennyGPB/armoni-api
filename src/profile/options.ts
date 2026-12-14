import { z } from 'zod';

import { MODULE_KEYS } from '../modules/registry.js';

/**
 * Options du profil et schémas des réponses (miroir de fluid-web/src/lib/profile/options.ts).
 * Les listes stockent des clés connues ou un texte libre court (« autre »).
 */

export const IDENTITIES = [
  'student',
  'employee',
  'freelancer',
  'entrepreneur',
  'developer',
  'trader',
  'manager',
  'teacher',
  'healthcare',
  'craftsman',
  'civilServant',
  'intern',
  'creator',
  'creative',
  'careerChange',
  'jobSeeker',
  'athlete',
  'parent',
  'retired',
] as const;

export const INTERESTS_COUNT = 26;
export const CHRONOTYPES = ['early', 'late'] as const;
export const DAILY_TIMES = ['lt30', '30to60', 'gt60'] as const;
export const TONES = ['COACH', 'BUDDY', 'SAGE', 'ASSISTANT'] as const;
export type ToneKey = (typeof TONES)[number];

export const MAX_STORED_ASPIRATIONS = 5;
export const FREE_TEXT_MAX = 60;

const tag = z.string().trim().min(1).max(FREE_TEXT_MAX);

function uniqueTags(max: number) {
  return z
    .array(tag)
    .max(max)
    .transform((tags) => [...new Set(tags)]);
}

export const rhythmSchema = z.strictObject({
  chronotype: z.enum(CHRONOTYPES).nullable(),
  dailyTime: z.enum(DAILY_TIMES).nullable(),
});
export type Rhythm = z.infer<typeof rhythmSchema>;

/** Lecture tolérante du JSON stocké (`UserProfile.rhythm`). */
export function readRhythm(value: unknown): Rhythm {
  const parsed = z
    .object({
      chronotype: z.enum(CHRONOTYPES).nullable(),
      dailyTime: z.enum(DAILY_TIMES).nullable(),
    })
    .partial()
    .safeParse(value);
  return {
    chronotype: parsed.success ? (parsed.data.chronotype ?? null) : null,
    dailyTime: parsed.success ? (parsed.data.dailyTime ?? null) : null,
  };
}

// ─── Schémas par étape ───────────────────────────────────────

export const identityStepSchema = z.strictObject({
  identityTags: z.array(z.enum(IDENTITIES)).max(IDENTITIES.length),
  identity: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .transform((value) => value || null),
});

export const aspirationsStepSchema = z.strictObject({
  aspirations: uniqueTags(MAX_STORED_ASPIRATIONS).pipe(z.array(tag).min(1)),
});

export const interestsStepSchema = z.strictObject({
  interests: uniqueTags(INTERESTS_COUNT + 3),
});

export const rhythmStepSchema = z.strictObject({ rhythm: rhythmSchema });

export const toneStepSchema = z.strictObject({ tone: z.enum(TONES) });

export const modulesStepSchema = z.strictObject({
  modules: z
    .array(z.enum(MODULE_KEYS))
    .min(1)
    .max(MODULE_KEYS.length)
    .transform((keys) => [...new Set(keys)]),
});

/** Heures du brief et du check-in déduites du rythme (miroir de fluid-web/src/lib/daily/day.ts). */
export function defaultDailyTimes(chronotype: string | null | undefined): {
  briefTime: string;
  checkinTime: string;
} {
  if (chronotype === 'early')
    return { briefTime: '07:00', checkinTime: '22:00' };
  if (chronotype === 'late')
    return { briefTime: '09:00', checkinTime: '23:30' };
  return { briefTime: '08:00', checkinTime: '22:30' };
}

export function isKnownOption<T extends string>(
  options: readonly T[],
  value: string,
): value is T {
  return (options as readonly string[]).includes(value);
}

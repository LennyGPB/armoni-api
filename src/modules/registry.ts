import { z } from 'zod';

/**
 * Registre des modules (miroir de fluid-web/src/modules/registry.ts, sans l'UI) :
 * questions d'onboarding, découpage en écrans, validation des réponses.
 * L'app mobile a sa propre copie des questions pour l'affichage ; ici, tout est revalidé.
 */

/** Miroir de l'enum Prisma `ModuleKey`, dans l'ordre d'affichage. */
export const MODULE_KEYS = [
  'READING',
  'FOOD',
  'TRAVEL',
  'SPORT',
  'ROUTINES',
  'BUDGET',
  'MENTAL',
  'SLEEP',
  'PETS',
  'COUPLE',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export function isModuleKey(value: unknown): value is ModuleKey {
  return (
    typeof value === 'string' &&
    (MODULE_KEYS as readonly string[]).includes(value)
  );
}

export type ModuleQuestion =
  | {
      id: string;
      kind: 'single';
      options: readonly string[];
      allowOther?: boolean;
    }
  | {
      id: string;
      kind: 'multi';
      options: readonly string[];
      allowOther?: boolean;
      max?: number;
    }
  | { id: string; kind: 'text'; maxLength: number }
  | { id: string; kind: 'number'; min: number; max: number }
  | { id: string; kind: 'books'; maxItems: number }
  | { id: string; kind: 'goal' };

export type ModuleDefinition = {
  key: ModuleKey;
  onboardingQuestions: readonly ModuleQuestion[];
  /** Écrans d'onboarding : 1 à 2 questions par écran (ids). */
  screens: readonly (readonly string[])[];
};

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const MODULES: Record<ModuleKey, ModuleDefinition> = {
  READING: {
    key: 'READING',
    onboardingQuestions: [
      { id: 'favoriteBooks', kind: 'books', maxItems: 3 },
      { id: 'format', kind: 'multi', options: ['paper', 'ereader', 'audio'] },
      { id: 'pace', kind: 'single', options: ['weekly', 'monthly', 'less'] },
    ],
    screens: [['favoriteBooks'], ['format', 'pace']],
  },
  FOOD: {
    key: 'FOOD',
    onboardingQuestions: [
      {
        id: 'diet',
        kind: 'single',
        options: [
          'omnivore',
          'vegetarian',
          'vegan',
          'halal',
          'kosher',
          'noPork',
        ],
        allowOther: true,
      },
      { id: 'avoid', kind: 'text', maxLength: 200 },
      {
        id: 'goal',
        kind: 'multi',
        options: ['healthy', 'bulk', 'weightLoss', 'cheapFast', 'pleasure'],
      },
      {
        id: 'cookingLevel',
        kind: 'single',
        options: ['beginner', 'intermediate', 'advanced'],
      },
      {
        id: 'maxTime',
        kind: 'single',
        options: ['lt15', '15to30', '30to60', 'gt60'],
      },
    ],
    screens: [['diet', 'avoid'], ['goal'], ['cookingLevel', 'maxTime']],
  },
  TRAVEL: {
    key: 'TRAVEL',
    onboardingQuestions: [
      {
        id: 'style',
        kind: 'multi',
        options: ['adventure', 'relax', 'culture', 'nature', 'city'],
      },
      {
        id: 'budget',
        kind: 'single',
        options: ['lt500', '500to1500', '1500to3000', 'gt3000'],
      },
      {
        id: 'frequency',
        kind: 'single',
        options: ['rarely', 'yearly', 'fewPerYear', 'monthly'],
      },
    ],
    screens: [['style'], ['budget', 'frequency']],
  },
  SPORT: {
    key: 'SPORT',
    onboardingQuestions: [
      {
        id: 'goal',
        kind: 'multi',
        options: [
          'fitness',
          'muscle',
          'weightLoss',
          'endurance',
          'flexibility',
        ],
      },
      {
        id: 'level',
        kind: 'single',
        options: ['beginner', 'intermediate', 'advanced'],
      },
      {
        id: 'equipment',
        kind: 'single',
        options: ['none', 'dumbbells', 'gym'],
      },
      { id: 'sessionsPerWeek', kind: 'number', min: 0, max: 14 },
    ],
    screens: [
      ['goal', 'level'],
      ['equipment', 'sessionsPerWeek'],
    ],
  },
  ROUTINES: {
    key: 'ROUTINES',
    // Pas de question : l'IA propose 3 habitudes à partir des aspirations.
    onboardingQuestions: [],
    screens: [],
  },
  BUDGET: {
    key: 'BUDGET',
    onboardingQuestions: [
      { id: 'currency', kind: 'single', options: CURRENCIES },
      {
        id: 'watch',
        kind: 'multi',
        options: [
          'groceries',
          'outings',
          'subscriptions',
          'transport',
          'shopping',
          'other',
        ],
      },
      { id: 'savingsGoal', kind: 'goal' },
    ],
    screens: [['currency', 'watch'], ['savingsGoal']],
  },
  MENTAL: {
    key: 'MENTAL',
    onboardingQuestions: [
      {
        id: 'goal',
        kind: 'multi',
        options: ['lessStress', 'betterMood', 'moreEnergy', 'stepBack'],
      },
    ],
    screens: [['goal']],
  },
  SLEEP: {
    key: 'SLEEP',
    onboardingQuestions: [
      { id: 'hours', kind: 'number', min: 5, max: 10 },
      {
        id: 'disturbs',
        kind: 'multi',
        options: ['screens', 'coffee', 'stress', 'lateMeal', 'alcohol'],
      },
    ],
    screens: [['hours', 'disturbs']],
  },
  PETS: {
    key: 'PETS',
    onboardingQuestions: [
      {
        id: 'species',
        kind: 'single',
        options: ['dog', 'cat', 'rabbit', 'bird', 'fish', 'other'],
      },
      { id: 'petName', kind: 'text', maxLength: 40 },
    ],
    screens: [['species', 'petName']],
  },
  COUPLE: {
    key: 'COUPLE',
    onboardingQuestions: [
      { id: 'partner', kind: 'text', maxLength: 40 },
      {
        id: 'likes',
        kind: 'multi',
        options: ['restaurant', 'nature', 'culture', 'games', 'cosy', 'sport'],
      },
      {
        id: 'outingBudget',
        kind: 'single',
        options: ['free', 'lt30', '30to80', 'gt80'],
      },
    ],
    screens: [['partner', 'likes'], ['outingBudget']],
  },
};

// ─── Validation des réponses ─────────────────────────────────

const choice = z.string().trim().min(1).max(80);

/** Couvertures acceptées : Google Books et Open Library (seules sources du catalogue). */
export const COVER_HOSTS =
  /^https:\/\/(books\.google\.com|books\.googleusercontent\.com|covers\.openlibrary\.org)\//;

const coverSchema = z
  .string()
  .max(500)
  .regex(COVER_HOSTS)
  .nullable()
  .catch(null);

/** Livre (module Lecture). Accepte aussi les anciens formats de fluid-web. */
export const bookSchema = z.union([
  z
    .string()
    .trim()
    .min(1)
    .max(160)
    .transform((title) => ({ title, author: null, cover: null })),
  z
    .object({
      title: z.string().trim().min(1).max(160),
      author: z.string().trim().max(120).nullable(),
      coverId: z.number().int().positive().nullable(),
    })
    .transform(({ title, author, coverId }) => ({
      title,
      author,
      cover: coverId
        ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`
        : null,
    })),
  z.object({
    title: z.string().trim().min(1).max(160),
    author: z.string().trim().max(120).nullable(),
    cover: coverSchema,
  }),
]);
export type Book = z.output<typeof bookSchema>;

export function readBooks(value: unknown): Book[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = bookSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export const savingsGoalSchema = z.object({
  name: z.string().trim().max(60),
  amount: z.number().positive().max(1_000_000_000).nullable(),
  /** Échéance "YYYY-MM". */
  deadline: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .nullable(),
});

export function questionSchema(question: ModuleQuestion): z.ZodType {
  switch (question.kind) {
    case 'single':
      return question.allowOther
        ? choice
        : z.enum(question.options as [string, ...string[]]);
    case 'multi': {
      const item = question.allowOther
        ? choice
        : z.enum(question.options as [string, ...string[]]);
      return z.preprocess(
        (value) => (typeof value === 'string' ? [value] : value),
        z
          .array(item)
          .max(question.max ?? question.options.length + 2)
          .transform((values) => [...new Set(values)]),
      );
    }
    case 'text':
      return z.string().trim().max(question.maxLength);
    case 'number':
      return z.number().int().min(question.min).max(question.max);
    case 'books':
      return z.array(bookSchema).max(question.maxItems);
    case 'goal':
      return savingsGoalSchema;
  }
}

/** Réponses d'un module : chaque question est facultative, toute clé inconnue est refusée. */
export function moduleAnswersSchema(key: ModuleKey) {
  const shape: Record<string, z.ZodType> = {};
  for (const question of MODULES[key].onboardingQuestions) {
    shape[question.id] = questionSchema(question).optional();
  }
  return z.strictObject(shape);
}

// ─── Réglages Routines ───────────────────────────────────────

export const routineHabitSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(80),
});

export const routinesSettingsSchema = z.object({
  suggestedHabits: z.array(z.string().trim().min(1).max(80)).max(5).default([]),
  habits: z.array(routineHabitSchema).max(20).default([]),
});
export type RoutinesSettings = z.infer<typeof routinesSettingsSchema>;

export function readRoutinesSettings(value: unknown): RoutinesSettings {
  const parsed = routinesSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : { suggestedHabits: [], habits: [] };
}

/** Devise par défaut selon la langue et le fuseau (module Budget). */
export function defaultCurrency(locale: string, timeZone: string): Currency {
  if (timeZone === 'Europe/London') return 'GBP';
  if (timeZone === 'Europe/Zurich') return 'CHF';
  if (locale === 'en' && timeZone.startsWith('America/')) {
    return timeZone === 'America/Toronto' || timeZone === 'America/Vancouver'
      ? 'CAD'
      : 'USD';
  }
  return 'EUR';
}

export function readBudgetCurrency(settings: unknown): Currency | null {
  const parsed = z.object({ currency: z.enum(CURRENCIES) }).safeParse(settings);
  return parsed.success ? parsed.data.currency : null;
}

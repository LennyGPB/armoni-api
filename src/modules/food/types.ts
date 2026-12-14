import { z } from 'zod';

/** Module Alimentation : formats partagés client / serveur (recettes, planning, réglages). */

export const AISLES = [
  'produce',
  'bakery',
  'meat',
  'fish',
  'dairy',
  'grocery',
  'frozen',
  'drinks',
  'household',
  'other',
] as const;
export type AisleKey = (typeof AISLES)[number];

export const MEAL_SLOTS = ['LUNCH', 'DINNER'] as const;
export type MealSlotKey = (typeof MEAL_SLOTS)[number];

export const MEAL_STATUSES = ['PLANNED', 'COOKED', 'OTHER', 'OUT'] as const;
export type MealStatusKey = (typeof MEAL_STATUSES)[number];

export const ingredientSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Quantité pour le nombre de personnes de la recette (null : « un peu de », « sel »). */
  quantity: z.number().positive().max(10_000).nullable(),
  unit: z.string().trim().max(20).nullable(),
  aisle: z.enum(AISLES),
});
export type Ingredient = z.infer<typeof ingredientSchema>;

export const recipeSchema = z.object({
  title: z.string().trim().min(1).max(100),
  minutes: z.number().int().min(1).max(600),
  servings: z.number().int().min(1).max(20),
  ingredients: z.array(ingredientSchema).min(1).max(30),
  steps: z.array(z.string().trim().min(1).max(300)).min(1).max(15),
  /** Plus riche en protéines (jour de séance de sport intense). */
  protein: z.boolean().default(false),
});
export type Recipe = z.infer<typeof recipeSchema>;

export const mealSchema = z.object({
  id: z.string().min(1).max(40),
  day: z.number().int().min(1).max(7),
  slot: z.enum(MEAL_SLOTS),
  status: z.enum(MEAL_STATUSES).default('PLANNED'),
  recipe: recipeSchema,
});
export type Meal = z.infer<typeof mealSchema>;
export const mealsSchema = z.array(mealSchema).max(14);

/** Réglages : réponses d'onboarding + préférences. */
export const foodSettingsSchema = z.object({
  diet: z.string().nullable().catch(null),
  avoid: z.string().max(300).nullable().catch(null),
  goal: z.array(z.string()).catch([]),
  cookingLevel: z.string().nullable().catch(null),
  maxTime: z.string().nullable().catch(null),
  people: z.number().int().min(1).max(12).catch(1),
  slots: z.enum(['DINNER', 'LUNCH', 'BOTH']).catch('DINNER'),
  likes: z.string().max(300).nullable().catch(null),
  dislikes: z.string().max(300).nullable().catch(null),
  /** Budget courses indicatif par semaine (devise principale). */
  groceryBudget: z.number().positive().max(100_000).nullable().catch(null),
});
export type FoodSettings = z.infer<typeof foodSettingsSchema>;

export function readFoodSettings(value: unknown): FoodSettings {
  const base = typeof value === 'object' && value !== null ? value : {};
  return foodSettingsSchema.parse({
    diet: null,
    avoid: null,
    goal: [],
    cookingLevel: null,
    maxTime: null,
    people: 1,
    slots: 'DINNER',
    likes: null,
    dislikes: null,
    groceryBudget: null,
    ...base,
  });
}

/** Temps max par repas (minutes) selon la réponse d'onboarding. */
export function maxMinutes(maxTime: string | null): number {
  return (
    { lt15: 15, '15to30': 30, '30to60': 60, gt60: 120 }[maxTime ?? ''] ?? 45
  );
}

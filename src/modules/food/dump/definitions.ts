import { z } from 'zod';

import { AISLES } from '../types.js';

/**
 * Outils du dump propres au module Alimentation (partie partagée client / serveur).
 * L'exécution est dans `./execute.ts` (serveur). `logMeal` (« j'ai mangé un burger ») reste un
 * outil du cœur du dump : simple trace, sans calcul de calories.
 */

export const FOOD_TOOL_NAMES = [
  'addShoppingItem',
  'updateFoodProfile',
] as const;
export type FoodToolName = (typeof FOOD_TOOL_NAMES)[number];

export const FOOD_DIETS = [
  'omnivore',
  'vegetarian',
  'vegan',
  'halal',
  'kosher',
  'noPork',
] as const;

export const foodToolInputSchemas = {
  addShoppingItem: z.object({
    name: z.string().describe('Product to buy, singular common name.'),
    quantity: z
      .string()
      .nullish()
      .describe('Quantity as said: "2", "1 kg", "un pack". Null if not said.'),
    aisle: z
      .enum(AISLES)
      .nullish()
      .describe(
        'Store aisle: produce, bakery, meat, fish, dairy, grocery, frozen, drinks, household, other.',
      ),
  }),
  updateFoodProfile: z.object({
    diet: z
      .enum(FOOD_DIETS)
      .nullish()
      .describe(
        'New diet if stated ("je suis devenu végétarien" → vegetarian).',
      ),
    avoid: z
      .string()
      .nullish()
      .describe(
        'A food to avoid from now on (allergy, intolerance, "je ne mange plus de porc").',
      ),
    dislike: z
      .string()
      .nullish()
      .describe(
        'A food the user does not like ("j\'aime pas les champignons").',
      ),
    reason: z.string().describe('Short quote of what the user said.'),
  }),
};

export const FOOD_TOOL_DESCRIPTIONS: Record<FoodToolName, string> = {
  addShoppingItem:
    'Something to buy at the store, added to the shopping list ("plus de lait", "ajoute des œufs").',
  updateFoodProfile:
    'A LASTING change in how the user eats: new diet, a food to avoid or that they dislike. Not a one-off meal. The user confirms before anything changes.',
};

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value ? value : null));

export const foodArgsSchemas = {
  addShoppingItem: z.object({
    name: text(120),
    quantity: optionalText(40),
    aisle: z.enum(AISLES).default('other'),
  }),
  updateFoodProfile: z
    .object({
      diet: z.enum(FOOD_DIETS).nullable(),
      avoid: optionalText(80),
      dislike: optionalText(80),
      reason: optionalText(200),
    })
    .refine((a) => a.diet || a.avoid || a.dislike, { path: ['diet'] }),
} as const;

export function normalizeFoodCall(
  tool: FoodToolName,
  input: unknown,
): { tool: FoodToolName; args: Record<string, unknown> } | null {
  switch (tool) {
    case 'addShoppingItem': {
      const parsed = foodToolInputSchemas.addShoppingItem.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          name: parsed.data.name,
          quantity: parsed.data.quantity ?? null,
          aisle: parsed.data.aisle ?? 'other',
        },
      };
    }
    case 'updateFoodProfile': {
      const parsed = foodToolInputSchemas.updateFoodProfile.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          diet: parsed.data.diet ?? null,
          avoid: parsed.data.avoid ?? null,
          dislike: parsed.data.dislike ?? null,
          reason: parsed.data.reason,
        },
      };
    }
  }
}

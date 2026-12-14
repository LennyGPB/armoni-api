import { foodKey } from './text.js';
import type { AisleKey, Meal } from './types.js';

export type ShoppingLine = {
  name: string;
  quantity: number | null;
  unit: string | null;
  aisle: AisleKey;
};

/** Quantité ramenée au nombre de personnes (arrondie proprement). */
export function scaleQuantity(
  quantity: number | null,
  servings: number,
  people: number,
): number | null {
  if (quantity === null) return null;
  const scaled = (quantity * people) / Math.max(1, servings);
  return scaled >= 10 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
}

/**
 * Liste de courses d'un planning : ingrédients des repas encore prévus, quantités adaptées
 * au nombre de personnes et additionnées (même aliment, même unité), sans ce que l'on a déjà.
 */
export function shoppingFromMeals(
  meals: Meal[],
  people: number,
  have: string[] = [],
): ShoppingLine[] {
  const owned = new Set(have.map(foodKey));
  const lines = new Map<string, ShoppingLine>();
  for (const meal of meals) {
    if (meal.status !== 'PLANNED') continue;
    for (const ingredient of meal.recipe.ingredients) {
      const key = foodKey(ingredient.name);
      if (owned.has(key)) continue;
      const unit = ingredient.unit?.trim().toLowerCase() || null;
      const id = `${key}|${unit ?? ''}`;
      const quantity = scaleQuantity(
        ingredient.quantity,
        meal.recipe.servings,
        people,
      );
      const current = lines.get(id);
      if (current) {
        current.quantity =
          current.quantity !== null && quantity !== null
            ? Math.round((current.quantity + quantity) * 10) / 10
            : (current.quantity ?? quantity);
      } else {
        lines.set(id, {
          name: ingredient.name,
          quantity,
          unit,
          aisle: ingredient.aisle,
        });
      }
    }
  }
  return [...lines.values()].sort(
    (a, b) => a.aisle.localeCompare(b.aisle) || a.name.localeCompare(b.name),
  );
}

/** Ingrédients d'une recette pas encore achetés (encore à acheter sur la liste). */
export function missingIngredients(
  meal: Meal,
  toBuy: { name: string }[],
): string[] {
  const pending = new Set(toBuy.map((item) => foodKey(item.name)));
  return meal.recipe.ingredients
    .filter((i) => pending.has(foodKey(i.name)))
    .map((i) => i.name);
}

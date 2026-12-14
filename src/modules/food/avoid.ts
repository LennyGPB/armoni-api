import { foodKey, splitList } from './text.js';
import type { Recipe } from './types.js';

/**
 * Aliments à éviter présents dans une recette (titre ou ingrédients). Les propositions de l'IA
 * sont vérifiées avec cette fonction : un repas qui en contient un est refusé.
 */
export function avoidedIn(
  recipe: Recipe,
  avoid: string | null,
  dislikes: string | null = null,
): string[] {
  const banned = [...splitList(avoid), ...splitList(dislikes)];
  if (banned.length === 0) return [];
  const haystack = [recipe.title, ...recipe.ingredients.map((i) => i.name)].map(
    foodKey,
  );
  return banned.filter((word) =>
    haystack.some(
      (text) => ` ${text} `.includes(` ${word} `) || text.includes(word),
    ),
  );
}

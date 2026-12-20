import type { FoodSettings } from './types.js';

const join = (a: string | null, b: string | null, by = ', ') =>
  [...new Set([a, b].filter(Boolean))].join(by) || null;

/** Les goûts de deux personnes réunis : rien de ce que l'une évite, les deux régimes respectés. */
export function mergeTastes(a: FoodSettings, b: FoodSettings): FoodSettings {
  const strict = (diet: string | null) => (diet === 'omnivore' ? null : diet);
  return {
    ...a,
    diet: join(strict(a.diet), strict(b.diet), ' + ') ?? a.diet ?? b.diet,
    avoid: join(a.avoid, b.avoid),
    dislikes: join(a.dislikes, b.dislikes),
    likes: join(a.likes, b.likes),
  };
}

import type { Meal, MealSlotKey } from './types.js';

/** Repas « de ce soir » : le dîner du jour, sinon le déjeuner (planning déjeuners seulement). */
export function tonightMeal(meals: Meal[], weekday: number): Meal | null {
  const today = meals.filter((m) => m.day === weekday);
  return (
    today.find((m) => m.slot === 'DINNER') ??
    today.find((m) => m.slot === 'LUNCH') ??
    null
  );
}

/** Déplace un repas vers un autre jour (échange avec le repas déjà prévu à ce créneau). */
export function moveMeal(meals: Meal[], mealId: string, toDay: number): Meal[] {
  const meal = meals.find((m) => m.id === mealId);
  if (!meal || meal.day === toDay) return meals;
  const target = meals.find((m) => m.day === toDay && m.slot === meal.slot);
  return meals.map((m) => {
    if (m.id === meal.id) return { ...m, day: toDay };
    if (target && m.id === target.id) return { ...m, day: meal.day };
    return m;
  });
}

/** Créneaux à planifier selon les réglages. */
export function slotsFor(setting: 'DINNER' | 'LUNCH' | 'BOTH'): MealSlotKey[] {
  return setting === 'BOTH' ? ['LUNCH', 'DINNER'] : [setting];
}

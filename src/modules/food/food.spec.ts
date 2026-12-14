import { describe, expect, it } from 'vitest';

import { avoidedIn } from './avoid.js';
import { moveMeal, slotsFor, tonightMeal } from './plan.js';
import {
  missingIngredients,
  scaleQuantity,
  shoppingFromMeals,
} from './shopping.js';
import type { Meal, Recipe } from './types.js';

const recipe = (
  title: string,
  ingredients: Recipe['ingredients'],
  servings = 2,
): Recipe => ({
  title,
  minutes: 20,
  servings,
  ingredients,
  steps: ['Cuire.'],
  protein: false,
});

const meal = (
  id: string,
  day: number,
  r: Recipe,
  slot: Meal['slot'] = 'DINNER',
  status: Meal['status'] = 'PLANNED',
): Meal => ({
  id,
  day,
  slot,
  status,
  recipe: r,
});

const pasta = recipe('Pâtes aux tomates', [
  { name: 'Pâtes', quantity: 200, unit: 'g', aisle: 'grocery' },
  { name: 'Tomates', quantity: 4, unit: null, aisle: 'produce' },
]);
const salad = recipe('Salade de tomates', [
  { name: 'tomate', quantity: 2, unit: null, aisle: 'produce' },
]);

describe('liste de courses', () => {
  it('additionne les quantités et adapte au nombre de personnes', () => {
    const lines = shoppingFromMeals(
      [meal('a', 1, pasta), meal('b', 2, salad)],
      4,
    );
    expect(lines).toContainEqual({
      name: 'Tomates',
      quantity: 12,
      unit: null,
      aisle: 'produce',
    });
    expect(lines).toContainEqual({
      name: 'Pâtes',
      quantity: 400,
      unit: 'g',
      aisle: 'grocery',
    });
  });

  it("ignore ce que l'on a déjà et les repas qui ne sont plus prévus", () => {
    const lines = shoppingFromMeals(
      [meal('a', 1, pasta), meal('b', 2, salad, 'DINNER', 'OUT')],
      2,
      ['pâtes'],
    );
    expect(lines.map((l) => l.name)).toEqual(['Tomates']);
  });

  it('arrondit proprement', () => {
    expect(scaleQuantity(1, 3, 2)).toBe(0.7);
    expect(scaleQuantity(null, 2, 4)).toBeNull();
  });

  it('liste ce qui manque encore pour un repas', () => {
    expect(
      missingIngredients(meal('a', 1, pasta), [{ name: 'tomates' }]),
    ).toEqual(['Tomates']);
  });
});

describe('aliments à éviter', () => {
  it('repère un aliment interdit dans le titre ou les ingrédients', () => {
    const risotto = recipe('Risotto aux champignons', [
      { name: 'Riz', quantity: 150, unit: 'g', aisle: 'grocery' },
    ]);
    expect(avoidedIn(risotto, 'champignons, arachides')).toEqual([
      'champignon',
    ]);
    expect(avoidedIn(pasta, 'champignons', 'tomates')).toEqual(['tomate']);
    expect(avoidedIn(pasta, null)).toEqual([]);
  });
});

describe('planning', () => {
  it('trouve le repas de ce soir', () => {
    const meals = [meal('a', 3, salad, 'LUNCH'), meal('b', 3, pasta)];
    expect(tonightMeal(meals, 3)?.id).toBe('b');
    expect(tonightMeal([meal('a', 3, salad, 'LUNCH')], 3)?.id).toBe('a');
    expect(tonightMeal(meals, 4)).toBeNull();
  });

  it('déplace un repas en échangeant avec celui du jour cible', () => {
    const moved = moveMeal([meal('a', 1, pasta), meal('b', 2, salad)], 'a', 2);
    expect(moved.map((m) => [m.id, m.day])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    expect(slotsFor('BOTH')).toEqual(['LUNCH', 'DINNER']);
  });
});

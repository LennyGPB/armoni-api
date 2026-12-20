import type { Prisma } from '../../generated/prisma/client.js';
import type { UserClock } from '../../daily/clock.js';
import { dayToDbDate, dbDateToDay, type LocalDay } from '../../daily/day.js';
import { lockFor } from '../../common/lock.js';
import { prisma } from '../../prisma/client.js';
import { isoWeekday, weekStart } from '../routines/streak.js';

import { tonightMeal } from './plan.js';
import { missingIngredients, shoppingFromMeals } from './shopping.js';
import { foodKey } from './text.js';
import {
  mealsSchema,
  readFoodSettings,
  recipeSchema,
  type FoodSettings,
  type Meal,
  type Recipe,
} from './types.js';

type Db = Prisma.TransactionClient | typeof prisma;

export async function getFoodSettings(
  userId: string,
  db: Db = prisma,
): Promise<FoodSettings> {
  const row = await db.userModule.findUnique({
    where: { userId_key: { userId, key: 'FOOD' } },
    select: { settings: true },
  });
  return readFoodSettings(row?.settings);
}

export type ActiveMealPlan = {
  id: string;
  weekStart: LocalDay;
  meals: Meal[];
  instruction: string | null;
};

export async function getActiveMealPlan(
  userId: string,
  db: Db = prisma,
): Promise<ActiveMealPlan | null> {
  const plan = await db.mealPlan.findFirst({
    where: { userId, active: true },
    orderBy: { createdAt: 'desc' },
    select: { id: true, weekStart: true, meals: true, instruction: true },
  });
  if (!plan) return null;
  const meals = mealsSchema.safeParse(plan.meals);
  return meals.success
    ? {
        id: plan.id,
        weekStart: dbDateToDay(plan.weekStart),
        meals: meals.data,
        instruction: plan.instruction,
      }
    : null;
}

/**
 * Modifie les repas de la semaine à partir de leur dernière version (deux changements
 * rapprochés ne s'effacent pas), puis la liste de courses si besoin. Null : pas de planning.
 */
export async function updateMeals(
  userId: string,
  change: (meals: Meal[]) => Meal[],
  shopping?: { people: number },
): Promise<ActiveMealPlan | null> {
  return prisma.$transaction(
    async (tx) => {
      await lockFor(tx, 'meals', userId);
      const plan = await getActiveMealPlan(userId, tx);
      if (!plan) return null;
      const next = { ...plan, meals: change(plan.meals) };
      await tx.mealPlan.update({
        where: { id: plan.id },
        data: { meals: next.meals },
      });
      if (shopping) await syncPlanShopping(userId, next, shopping.people, tx);
      return next;
    },
    { timeout: 15_000 },
  );
}

/**
 * Liste de courses issue du planning : les articles « planning » non achetés sont recalculés
 * (quantités additionnées, nombre de personnes) ; les articles déjà notés « je l'ai » sont exclus.
 */
export async function syncPlanShopping(
  userId: string,
  plan: ActiveMealPlan,
  people: number,
  db: Db = prisma,
) {
  const have = await db.shoppingListItem.findMany({
    where: { userId, have: true },
    select: { name: true },
  });
  const bought = await db.shoppingListItem.findMany({
    where: { userId, source: 'PLAN', planId: plan.id, checked: true },
    select: { name: true },
  });
  const lines = shoppingFromMeals(
    plan.meals,
    people,
    [...have, ...bought].map((i) => i.name),
  );
  await db.shoppingListItem.deleteMany({
    where: { userId, source: 'PLAN', checked: false, have: false },
  });
  if (lines.length > 0)
    await db.shoppingListItem.createMany({
      data: lines.map((line) => ({
        userId,
        ...line,
        source: 'PLAN' as const,
        planId: plan.id,
      })),
    });
}

export type ShoppingView = {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  aisle: Meal['recipe']['ingredients'][number]['aisle'];
  checked: boolean;
  have: boolean;
};

export async function getShopping(userId: string): Promise<ShoppingView[]> {
  return prisma.shoppingListItem.findMany({
    where: { userId },
    orderBy: [{ aisle: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      quantity: true,
      unit: true,
      aisle: true,
      checked: true,
      have: true,
    },
  });
}

export type FoodOverview = {
  settings: FoodSettings;
  plan: ActiveMealPlan | null;
  /** Le planning couvre-t-il la semaine en cours ? */
  current: boolean;
  weekday: number;
  tonight: (Meal & { missing: string[] }) | null;
  toBuy: number;
  favorites: { id: string; title: string; recipe: Recipe }[];
};

export async function getFoodOverview(clock: UserClock): Promise<FoodOverview> {
  const { userId, today } = clock;
  const [settings, plan, shopping, favorites] = await Promise.all([
    getFoodSettings(userId),
    getActiveMealPlan(userId),
    getShopping(userId),
    prisma.favoriteRecipe.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true, recipe: true },
    }),
  ]);
  const weekday = isoWeekday(today);
  const current = plan?.weekStart === weekStart(today);
  const meal = plan && current ? tonightMeal(plan.meals, weekday) : null;
  const toBuy = shopping.filter((i) => !i.checked && !i.have);
  return {
    settings,
    plan,
    current: Boolean(current),
    weekday,
    tonight: meal
      ? { ...meal, missing: missingIngredients(meal, toBuy) }
      : null,
    toBuy: toBuy.length,
    favorites: favorites.flatMap((f) => {
      const recipe = recipeSchema.safeParse(f.recipe);
      return recipe.success
        ? [{ id: f.id, title: f.title, recipe: recipe.data }]
        : [];
    }),
  };
}

/** Nom normalisé d'un article (comparaison des listes). */
export const itemKey = foodKey;

/** Lundi de la semaine à planifier : la semaine en cours. */
export function planWeekStart(today: LocalDay): Date {
  return dayToDbDate(weekStart(today));
}

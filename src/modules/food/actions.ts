import { revalidatePath } from '../../rpc/next.js';
import { z } from 'zod';

import { auth } from '../../rpc/next.js';
import { getUserClock } from '../../daily/clock.js';
import { prisma } from '../../prisma/client.js';
import { allowRequest } from '../../common/rate-limit.js';

import { generateMealPlan, suggestRecipe, tonightIdeas } from './ai/plan.js';
import { foodOwner } from './household.js';
import { moveMeal } from './plan.js';
import {
  getActiveMealPlan,
  getCookingSettings,
  getFoodSettings,
  updateMeals,
} from './service.js';
import { AISLES, MEAL_STATUSES, recipeSchema, type Recipe } from './types.js';

export type FoodActionResult =
  | { ok: true }
  | { ok: false; error: 'unauthorized' | 'invalid' | 'rate_limited' | 'ai' };

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

function refresh() {
  revalidatePath('/');
  revalidatePath('/food', 'layout');
}

const id = z.string().min(1).max(64);

/** Génère, régénère, ou modifie en langage naturel le planning de la semaine. */
export async function generatePlanAction(
  instruction: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  const parsed = z
    .string()
    .trim()
    .max(300)
    .nullable()
    .safeParse(instruction ?? null);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  if (!allowRequest(`food-plan:${uid}`, 5, 10 * 60_000))
    return { ok: false, error: 'rate_limited' };
  await prisma.userModule.upsert({
    where: { userId_key: { userId: uid, key: 'FOOD' } },
    create: { userId: uid, key: 'FOOD', enabled: true },
    update: {},
  });
  const result = await generateMealPlan(
    await getUserClock(uid),
    parsed.data || null,
  );
  refresh();
  return result.ok ? { ok: true } : { ok: false, error: 'ai' };
}

/** « Autre idée » / « pas envie de ça » : une nouvelle recette pour ce repas, la liste s'ajuste. */
export async function swapMeal(
  mealId: unknown,
  wish: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsedId = id.safeParse(mealId);
  const parsedWish = z
    .string()
    .trim()
    .max(200)
    .nullable()
    .safeParse(wish ?? null);
  if (!uid || !parsedId.success || !parsedWish.success)
    return { ok: false, error: 'invalid' };
  if (!allowRequest(`food-swap:${uid}`, 10, 10 * 60_000))
    return { ok: false, error: 'rate_limited' };
  const [clock, plan, settings] = await Promise.all([
    getUserClock(uid),
    getActiveMealPlan(uid),
    getCookingSettings(uid),
  ]);
  const meal = plan?.meals.find((m) => m.id === parsedId.data);
  if (!plan || !meal) return { ok: false, error: 'invalid' };
  const others = plan.meals
    .filter((m) => m.id !== meal.id)
    .map((m) => m.recipe.title)
    .join(', ');
  const recipe = await suggestRecipe(
    clock,
    settings,
    `Replace "${meal.recipe.title}" (${meal.slot.toLowerCase()}) with something different.${parsedWish.data ? ` The user says: "${parsedWish.data}".` : ''} Other meals this week: ${others}.`,
  );
  if (!recipe) return { ok: false, error: 'ai' };
  await updateMeals(
    uid,
    (meals) =>
      meals.map((m) =>
        m.id === meal.id ? { ...m, recipe, status: 'PLANNED' as const } : m,
      ),
    settings,
  );
  refresh();
  return { ok: true };
}

/** Déplace un repas vers un autre jour (échange avec le repas prévu ce jour-là). */
export async function moveMealAction(
  mealId: unknown,
  day: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsedId = id.safeParse(mealId);
  const parsedDay = z.number().int().min(1).max(7).safeParse(day);
  if (!uid || !parsedId.success || !parsedDay.success)
    return { ok: false, error: 'invalid' };
  const plan = await updateMeals(uid, (meals) =>
    moveMeal(meals, parsedId.data, parsedDay.data),
  );
  if (!plan) return { ok: false, error: 'invalid' };
  refresh();
  return { ok: true };
}

/** Statut d'un repas : prévu, cuisiné, mangé autre chose, dehors (la liste de courses s'ajuste). */
export async function setMealStatus(
  mealId: unknown,
  status: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsedId = id.safeParse(mealId);
  const parsedStatus = z.enum(MEAL_STATUSES).safeParse(status);
  if (!uid || !parsedId.success || !parsedStatus.success)
    return { ok: false, error: 'invalid' };
  const settings = await getFoodSettings(uid);
  const plan = await updateMeals(
    uid,
    (meals) =>
      meals.map((m) =>
        m.id === parsedId.data ? { ...m, status: parsedStatus.data } : m,
      ),
    parsedStatus.data === 'OUT' || parsedStatus.data === 'PLANNED'
      ? settings
      : undefined,
  );
  if (!plan) return { ok: false, error: 'invalid' };
  refresh();
  return { ok: true };
}

/** Garder une recette en favori (ou la retirer). */
export async function toggleFavorite(
  recipe: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsed = recipeSchema.safeParse(recipe);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const existing = await prisma.favoriteRecipe.findFirst({
    where: { userId: uid, title: parsed.data.title },
    select: { id: true },
  });
  if (existing)
    await prisma.favoriteRecipe.delete({ where: { id: existing.id } });
  else
    await prisma.favoriteRecipe.create({
      data: { userId: uid, title: parsed.data.title, recipe: parsed.data },
    });
  refresh();
  return { ok: true };
}

/** Une recette favorite remplace un repas de la semaine. */
export async function applyFavorite(
  favoriteId: unknown,
  mealId: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsedFav = id.safeParse(favoriteId);
  const parsedMeal = id.safeParse(mealId);
  if (!uid || !parsedFav.success || !parsedMeal.success)
    return { ok: false, error: 'invalid' };
  const [favorite, settings] = await Promise.all([
    prisma.favoriteRecipe.findFirst({
      where: { id: parsedFav.data, userId: uid },
      select: { recipe: true },
    }),
    getFoodSettings(uid),
  ]);
  const recipe = recipeSchema.safeParse(favorite?.recipe);
  if (!recipe.success) return { ok: false, error: 'invalid' };
  const plan = await updateMeals(
    uid,
    (meals) =>
      meals.map((m) =>
        m.id === parsedMeal.data
          ? { ...m, recipe: recipe.data, status: 'PLANNED' as const }
          : m,
      ),
    settings,
  );
  if (!plan) return { ok: false, error: 'invalid' };
  refresh();
  return { ok: true };
}

/** 3 idées pour ce soir (sans repas prévu). */
export async function tonightIdeasAction(): Promise<Recipe[]> {
  const uid = await userId();
  if (!uid || !allowRequest(`food-ideas:${uid}`, 5, 10 * 60_000)) return [];
  return tonightIdeas(await getUserClock(uid));
}

// ─── Liste de courses ────────────────────────────────────────

export async function toggleShoppingItem(
  itemId: unknown,
  field: unknown,
  /** État voulu : à deux sur la même liste, une simple bascule annulerait celle de l'autre. */
  value?: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsedId = id.safeParse(itemId);
  const parsedField = z.enum(['checked', 'have']).safeParse(field);
  const parsedValue = z.boolean().nullish().safeParse(value);
  if (!uid || !parsedId.success || !parsedField.success || !parsedValue.success)
    return { ok: false, error: 'invalid' };
  const item = await prisma.shoppingListItem.findFirst({
    where: { id: parsedId.data, userId: await foodOwner(uid) },
    select: { checked: true, have: true },
  });
  if (!item) return { ok: false, error: 'invalid' };
  await prisma.shoppingListItem.update({
    where: { id: parsedId.data },
    data: {
      [parsedField.data]: parsedValue.data ?? !item[parsedField.data],
    },
  });
  refresh();
  return { ok: true };
}

export async function addShoppingItemAction(
  input: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(120),
      aisle: z.enum(AISLES).default('other'),
    })
    .safeParse(input);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  await prisma.shoppingListItem.create({
    data: {
      userId: await foodOwner(uid),
      name: parsed.data.name,
      aisle: parsed.data.aisle,
      source: 'MANUAL',
    },
  });
  refresh();
  return { ok: true };
}

/** Vider ce qui a été acheté (fin des courses). */
export async function clearBought(): Promise<FoodActionResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  await prisma.shoppingListItem.deleteMany({
    where: { userId: await foodOwner(uid), checked: true },
  });
  refresh();
  return { ok: true };
}

const settingsSchema = z.object({
  people: z.number().int().min(1).max(12),
  slots: z.enum(['DINNER', 'LUNCH', 'BOTH']),
  likes: z.string().trim().max(300).nullable(),
  dislikes: z.string().trim().max(300).nullable(),
  groceryBudget: z.number().positive().max(100_000).nullable(),
});

/** Préférences : personnes, repas à planifier, goûts, budget courses indicatif. */
export async function updateFoodSettings(
  input: unknown,
): Promise<FoodActionResult> {
  const uid = await userId();
  const parsed = settingsSchema.safeParse(input);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const current = await getFoodSettings(uid);
  const settings = {
    ...current,
    ...parsed.data,
    likes: parsed.data.likes || null,
    dislikes: parsed.data.dislikes || null,
  };
  await prisma.userModule.upsert({
    where: { userId_key: { userId: uid, key: 'FOOD' } },
    create: { userId: uid, key: 'FOOD', enabled: true, settings },
    update: { settings },
  });
  const owner = await foodOwner(uid);
  if (owner !== uid) {
    // À deux, ce qui règle le planning se range chez l'hôte.
    const { people, slots, groceryBudget } = parsed.data;
    await prisma.userModule.updateMany({
      where: { userId: owner, key: 'FOOD' },
      data: {
        settings: {
          ...(await getFoodSettings(owner)),
          people,
          slots,
          groceryBudget,
        },
      },
    });
  }
  refresh();
  return { ok: true };
}

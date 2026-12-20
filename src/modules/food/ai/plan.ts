import { generateText, Output } from 'ai';
import { z } from 'zod';

import { recordAiCall } from '../../../ai/calls.js';
import { aiModel } from '../../../ai/ai.js';
import { env } from '../../../config/env.js';
import { getUserContext } from '../../../ai/context.js';
import { classifyAiError, type AiError } from '../../../ai/ai.js';
import { summarizeUsage } from '../../../ai/ai.js';
import type { UserClock } from '../../../daily/clock.js';
import { prisma } from '../../../prisma/client.js';
import { getActivePlan } from '../../sport/service.js';
import { getMainCurrency } from '../../budget/service.js';

import { avoidedIn } from '../avoid.js';
import { foodOwner } from '../household.js';
import { slotsFor } from '../plan.js';
import {
  getActiveMealPlan,
  getCookingSettings,
  planWeekStart,
  syncPlanShopping,
} from '../service.js';
import {
  AISLES,
  maxMinutes,
  recipeSchema,
  type FoodSettings,
  type Meal,
  type Recipe,
} from '../types.js';

const LANGUAGE = { fr: 'French', en: 'English' } as const;
const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const aiRecipe = z.object({
  title: z.string(),
  minutes: z.number(),
  ingredients: z.array(
    z.object({
      name: z.string(),
      quantity: z.number().nullable(),
      unit: z
        .string()
        .nullable()
        .describe('"g", "ml", "c. à soupe"… or null for pieces.'),
      aisle: z.enum(AISLES),
    }),
  ),
  steps: z.array(z.string()).describe('3 to 7 short steps.'),
  protein: z
    .boolean()
    .describe('true if this meal is protein-rich (sport day).'),
});

/** Recette de l'IA → recette validée (pour `people` personnes). */
function toRecipe(
  raw: z.infer<typeof aiRecipe>,
  people: number,
): Recipe | null {
  const parsed = recipeSchema.safeParse({
    title: raw.title.trim().slice(0, 100),
    minutes: Math.min(600, Math.max(1, Math.round(raw.minutes))),
    servings: people,
    ingredients: raw.ingredients.slice(0, 30).map((i) => ({
      name: i.name.trim().slice(0, 80),
      quantity:
        i.quantity !== null && Number.isFinite(i.quantity) && i.quantity > 0
          ? Math.round(i.quantity * 10) / 10
          : null,
      unit: i.unit?.trim().slice(0, 20) || null,
      aisle: i.aisle,
    })),
    steps: raw.steps
      .slice(0, 15)
      .map((s) => s.trim().slice(0, 300))
      .filter(Boolean),
    protein: raw.protein,
  });
  return parsed.success ? parsed.data : null;
}

/** Contexte commun des demandes de recettes (profil, contraintes, sport, budget). */
async function constraints(clock: UserClock, settings: FoodSettings) {
  const [context, sport, currency] = await Promise.all([
    getUserContext(clock.userId),
    getActivePlan(clock.userId).catch(() => null),
    getMainCurrency(clock.userId),
  ]);
  const sportDays = sport?.sessions
    .map((s) => `${DAY_NAMES[s.day - 1]} (${s.title})`)
    .join(', ');
  const muscle = settings.goal.includes('bulk');
  return {
    context,
    text: `User profile:\n${context.profileText}

Food settings:
- diet: ${settings.diet ?? 'omnivore'}
- NEVER use (allergies, intolerances, refusals): ${[settings.avoid, settings.dislikes].filter(Boolean).join(', ') || 'nothing'}
- likes: ${settings.likes ?? 'not said'}
- goals: ${settings.goal.join(', ') || 'eat healthy, simple and good'}
- cooking level: ${settings.cookingLevel ?? 'beginner'}
- max time per meal: ${maxMinutes(settings.maxTime)} min
- people: ${settings.people}
- weekly groceries budget (indicative): ${settings.groceryBudget ? `${settings.groceryBudget} ${currency}` : 'not set'}
${sportDays ? `- sport sessions this week: ${sportDays}${muscle || settings.goal.includes('healthy') ? ' → on those days, a slightly more protein-rich meal' : ''}` : ''}`,
  };
}

const RULES = (
  locale: 'fr' | 'en',
) => `- Realistic home cooking, simple on weekdays, varied over the week; reuse ingredients across meals to limit waste and cost.
- Quantities for the number of people. Short steps. Everything in ${LANGUAGE[locale]}.
- Respect the diet and NEVER include any food from the "NEVER use" list, not even as an option or a garnish.
- No medical or strict nutritional advice, no calories: healthy, simple and good.`;

/** Repas qui enfreignent la liste à éviter : on les écarte. */
function clean(
  meals: Meal[],
  settings: FoodSettings,
): { kept: Meal[]; rejected: Meal[] } {
  const kept: Meal[] = [];
  const rejected: Meal[] = [];
  for (const meal of meals)
    (avoidedIn(meal.recipe, settings.avoid, settings.dislikes).length
      ? rejected
      : kept
    ).push(meal);
  return { kept, rejected };
}

export type FoodAiResult =
  { ok: true } | { ok: false; error: AiError | 'invalid' };

/** Planning de la semaine en cours (ou sa régénération, ou un changement en langage naturel). */
export async function generateMealPlan(
  clock: UserClock,
  instruction: string | null,
): Promise<FoodAiResult> {
  const settings = await getCookingSettings(clock.userId);
  const [{ context, text }, previous, favorites] = await Promise.all([
    constraints(clock, settings),
    getActiveMealPlan(clock.userId),
    prisma.favoriteRecipe.findMany({
      where: { userId: clock.userId },
      select: { title: true },
      take: 10,
    }),
  ]);
  const slots = slotsFor(settings.slots);
  const wanted = DAY_NAMES.flatMap((_, i) =>
    slots.map((slot) => ({ day: i + 1, slot })),
  );
  const started = performance.now();
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: `You are the meal planner of FLUID, a "second brain" app. Plan the week's meals: ${slots.join(' and ')} for every day (${wanted.length} meals).
${RULES(context.locale)}
- Favorites the user likes (you may propose one or two again): ${favorites.map((f) => f.title).join(', ') || 'none'}.`,
      prompt: `${text}
${previous ? `\nCurrent plan (keep it if not asked otherwise): ${previous.meals.map((m) => `${DAY_NAMES[m.day - 1]} ${m.slot}: ${m.recipe.title}`).join('; ')}` : ''}
${instruction ? `\nThe user asks: "${instruction}"` : ''}`,
      output: Output.object({
        schema: z.object({
          meals: z.array(
            z.object({
              day: z.number().describe('1 = Monday … 7 = Sunday.'),
              slot: z.enum(['LUNCH', 'DINNER']),
              recipe: aiRecipe,
            }),
          ),
        }),
      }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 12_000,
      maxRetries: 1,
      timeout: 120_000,
    });
    const aiCallId = await recordAiCall({
      userId: clock.userId,
      kind: 'FOOD_PLAN',
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
    });
    const seen = new Set<string>();
    const meals: Meal[] = [];
    for (const raw of result.output.meals) {
      const key = `${raw.day}|${raw.slot}`;
      if (
        raw.day < 1 ||
        raw.day > 7 ||
        !slots.includes(raw.slot) ||
        seen.has(key)
      )
        continue;
      const recipe = toRecipe(raw.recipe, settings.people);
      if (!recipe) continue;
      seen.add(key);
      meals.push({
        id: `m${raw.day}${raw.slot[0]}${Date.now().toString(36).slice(-4)}`,
        day: raw.day,
        slot: raw.slot,
        status: 'PLANNED',
        recipe,
      });
    }
    const cleaned = clean(meals, settings);
    let kept = cleaned.kept;
    const rejected = cleaned.rejected;
    // Un repas qui contient un aliment à éviter est remplacé (une tentative par repas, trois au plus).
    for (const bad of rejected.slice(0, 3)) {
      const replacement = await suggestRecipe(
        clock,
        settings,
        `Replace "${bad.recipe.title}" (${DAY_NAMES[bad.day - 1]} ${bad.slot}).`,
      );
      if (replacement) kept.push({ ...bad, recipe: replacement });
    }
    kept = kept.sort((a, b) => a.day - b.day || a.slot.localeCompare(b.slot));
    if (kept.length === 0) return { ok: false, error: 'invalid' };

    const plan = await prisma.$transaction(async (tx) => {
      const owner = await foodOwner(clock.userId, tx);
      await tx.mealPlan.updateMany({
        where: { userId: owner, active: true },
        data: { active: false },
      });
      return tx.mealPlan.create({
        data: {
          userId: owner,
          weekStart: planWeekStart(clock.today),
          meals: kept,
          instruction: instruction?.slice(0, 300) ?? null,
          aiCallId,
        },
        select: { id: true },
      });
    });
    await syncPlanShopping(
      clock.userId,
      { id: plan.id, weekStart: clock.today, meals: kept, instruction },
      settings.people,
    );
    return { ok: true };
  } catch (error) {
    const aiError = classifyAiError(error);
    await recordAiCall({
      userId: clock.userId,
      kind: 'FOOD_PLAN',
      error: aiError,
    });
    return { ok: false, error: aiError };
  }
}

/** Une recette (« autre idée », « pas envie de ça ce soir », remplacement). Vérifiée : jamais d'aliment à éviter. */
export async function suggestRecipe(
  clock: UserClock,
  settings: FoodSettings,
  ask: string,
): Promise<Recipe | null> {
  const { context, text } = await constraints(clock, settings);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const started = performance.now();
    try {
      const result = await generateText({
        model: aiModel(),
        instructions: `You suggest ONE meal recipe for FLUID, a "second brain" app.\n${RULES(context.locale)}`,
        prompt: `${text}\n\n${ask}`,
        output: Output.object({ schema: z.object({ recipe: aiRecipe }) }),
        providerOptions: { anthropic: { effort: 'low' } },
        maxOutputTokens: 2000,
        maxRetries: 1,
        timeout: 45_000,
      });
      await recordAiCall({
        userId: clock.userId,
        kind: 'FOOD_PLAN',
        usage: summarizeUsage(
          result.response.modelId || env().AI_MODEL,
          result.totalUsage,
          performance.now() - started,
        ),
      });
      const recipe = toRecipe(result.output.recipe, settings.people);
      if (
        recipe &&
        avoidedIn(recipe, settings.avoid, settings.dislikes).length === 0
      )
        return recipe;
    } catch (error) {
      await recordAiCall({
        userId: clock.userId,
        kind: 'FOOD_PLAN',
        error: classifyAiError(error),
      });
      return null;
    }
  }
  return null;
}

/** « Qu'est-ce que je mange ce soir ? » sans repas prévu : 3 idées avec ce qui a déjà été acheté. */
export async function tonightIdeas(clock: UserClock): Promise<Recipe[]> {
  const settings = await getCookingSettings(clock.userId);
  const bought = await prisma.shoppingListItem.findMany({
    where: {
      userId: await foodOwner(clock.userId),
      OR: [{ checked: true }, { have: true }],
    },
    select: { name: true },
    take: 40,
  });
  const { context, text } = await constraints(clock, settings);
  const started = performance.now();
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: `You suggest 3 quick dinner ideas for FLUID, a "second brain" app, using mostly what the user already has.\n${RULES(context.locale)}`,
      prompt: `${text}\n\nAlready at home: ${bought.map((b) => b.name).join(', ') || 'basic pantry items'}`,
      output: Output.object({
        schema: z.object({ recipes: z.array(aiRecipe) }),
      }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 4000,
      maxRetries: 1,
      timeout: 60_000,
    });
    await recordAiCall({
      userId: clock.userId,
      kind: 'FOOD_PLAN',
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
    });
    return result.output.recipes
      .map((r) => toRecipe(r, settings.people))
      .filter(
        (r): r is Recipe =>
          r !== null &&
          avoidedIn(r, settings.avoid, settings.dislikes).length === 0,
      )
      .slice(0, 3);
  } catch (error) {
    await recordAiCall({
      userId: clock.userId,
      kind: 'FOOD_PLAN',
      error: classifyAiError(error),
    });
    return [];
  }
}

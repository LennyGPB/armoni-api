import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import {
  getActiveMealPlan,
  getFoodOverview,
  getShopping,
} from '../modules/food/service.js';
import { prisma } from '../prisma/client.js';

const idSchema = z.string().min(1).max(64);

/** Lectures du module Food (miroir des pages /food de fluid-web). */
@Controller('views/food')
export class FoodViews {
  /** Page principale : ce soir, la semaine, le compteur de courses, les préférences. */
  @Get()
  async page(@CurrentUserId() userId: string) {
    const overview = await getFoodOverview(await getUserClock(userId));
    const { favorites, ...rest } = overview;
    return { ...rest, favorites: favorites.length };
  }

  /** Liste de courses. */
  @Get('shopping')
  async shopping(@CurrentUserId() userId: string) {
    return { items: await getShopping(userId) };
  }

  /** Recettes favorites (+ le repas de ce soir, que l'on peut remplacer). */
  @Get('favorites')
  async favorites(@CurrentUserId() userId: string) {
    const overview = await getFoodOverview(await getUserClock(userId));
    return {
      favorites: overview.favorites,
      tonightMealId: overview.tonight?.id ?? null,
    };
  }

  /** Fiche recette d'un repas du planning actif. */
  @Get('recipe/:mealId')
  async recipe(
    @CurrentUserId() userId: string,
    @Param('mealId', { schema: idSchema }) mealId: string,
  ) {
    const plan = await getActiveMealPlan(userId);
    const meal = plan?.meals.find((m) => m.id === mealId);
    if (!meal) throw new NotFoundException('not_found');
    const favorite = await prisma.favoriteRecipe.findFirst({
      where: { userId, title: meal.recipe.title },
      select: { id: true },
    });
    return { meal, favorite: Boolean(favorite) };
  }
}

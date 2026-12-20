import type { ProposedAction } from '../../../dump/schemas.js';

import type { ModuleDumpTools } from '../../types.js';
import { foodOwner } from '../household.js';
import { getFoodSettings } from '../service.js';
import { recipeSchema } from '../types.js';

type Action<T extends ProposedAction['tool']> = Extract<
  ProposedAction,
  { tool: T }
>;

/** Outils du dump du module Alimentation. */
export const foodDumpTools: ModuleDumpTools = {
  addShoppingItem: {
    execute: async (tx, ctx, action: Action<'addShoppingItem'>) => {
      const { name, quantity, aisle } = action.args;
      const number =
        quantity && /^\d+([.,]\d+)?$/.test(quantity.trim())
          ? Number(quantity.replace(',', '.'))
          : null;
      await tx.shoppingListItem.create({
        data: {
          userId: await foodOwner(ctx.userId, tx),
          name: name.slice(0, 120),
          quantity: number,
          unit: number === null && quantity ? quantity.slice(0, 20) : null,
          aisle,
          source: 'DUMP',
        },
      });
    },
  },
  updateFoodProfile: {
    execute: async (tx, ctx, action: Action<'updateFoodProfile'>) => {
      const { diet, avoid, dislike } = action.args;
      const current = await getFoodSettings(ctx.userId, tx);
      const append = (list: string | null, item: string | null) =>
        item ? [list, item].filter(Boolean).join(', ').slice(0, 300) : list;
      const settings = {
        ...current,
        ...(diet ? { diet } : {}),
        avoid: append(current.avoid, avoid),
        dislikes: append(current.dislikes, dislike),
      };
      await tx.userModule.upsert({
        where: { userId_key: { userId: ctx.userId, key: 'FOOD' } },
        create: { userId: ctx.userId, key: 'FOOD', enabled: true, settings },
        update: { settings },
      });
    },
  },
  saveRecipe: {
    execute: async (tx, ctx, action: Action<'saveRecipe'>) => {
      // Rangée dans les recettes gardées ; la même, partagée deux fois, est remplacée.
      const recipe = recipeSchema.parse(action.args);
      const { userId } = ctx;
      await tx.favoriteRecipe.deleteMany({
        where: { userId, title: recipe.title },
      });
      await tx.favoriteRecipe.create({
        data: { userId, title: recipe.title, recipe },
      });
    },
  },
};

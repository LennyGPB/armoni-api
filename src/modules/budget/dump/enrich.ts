import type { ProposedAction } from '../../../dump/schemas.js';
import { prisma } from '../../../prisma/client.js';
import { habitScore } from '../../routines/match.js';

import type { ModuleContext } from '../../types.js';
import { merchantKey } from '../merchant.js';
import { tripOn } from '../../travel/service.js';

/**
 * À l'analyse d'un dump :
 * - une dépense prend la catégorie retenue pour son commerçant (correction passée de l'utilisateur) ;
 * - une somme mise de côté retrouve son objectif d'épargne (nom approximatif).
 */
export async function enrichBudgetActions(
  ctx: ModuleContext,
  actions: ProposedAction[],
): Promise<ProposedAction[]> {
  const expenses = actions.filter((a) => a.tool === 'logExpense');
  const savings = actions.filter((a) => a.tool === 'addSavings');
  if (expenses.length === 0 && savings.length === 0) return actions;

  const [memory, goals] = await Promise.all([
    prisma.merchantCategory.findMany({
      where: { userId: ctx.userId },
      select: { merchantKey: true, category: true },
    }),
    savings.length
      ? prisma.savingsGoal.findMany({
          where: { userId: ctx.userId, archived: false },
          select: { id: true, name: true },
        })
      : [],
  ]);
  const learned = new Map(memory.map((m) => [m.merchantKey, m.category]));

  const tripCache = new Map<string, string | null>();
  const tripFor = async (day: string) => {
    if (!tripCache.has(day))
      tripCache.set(day, (await tripOn(ctx.userId, day))?.id ?? null);
    return tripCache.get(day) ?? null;
  };
  const enriched: ProposedAction[] = [];
  for (const action of actions) {
    if (action.tool === 'logExpense') {
      const key = merchantKey(action.args.label);
      const category = key ? learned.get(key) : undefined;
      // Dépense pendant un voyage : rattachée au voyage (module Voyage), en plus du Budget.
      const tripId = await tripFor(action.args.date);
      enriched.push({
        ...action,
        args: {
          ...action.args,
          ...(category ? { category, learned: true } : {}),
          tripId,
        },
      });
      continue;
    }
    enriched.push(action);
  }
  return enriched.map((action) => {
    if (action.tool === 'addSavings') {
      const best = goals
        .map((goal) => ({
          goal,
          score: habitScore(action.args.goal, goal.name),
        }))
        .filter((g) => g.score >= 0.5)
        .sort((a, b) => b.score - a.score)[0];
      return best
        ? {
            ...action,
            args: {
              ...action.args,
              goal: best.goal.name,
              goalId: best.goal.id,
            },
          }
        : action;
    }
    return action;
  });
}

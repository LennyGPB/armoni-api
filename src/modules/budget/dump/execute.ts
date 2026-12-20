import type { ProposedAction } from '../../../dump/schemas.js';
import { dayToDbDate } from '../../../daily/day.js';

import type { ModuleDumpTools } from '../../types.js';
import { getRate } from '../fx.server.js';
import { toMinor } from '../money.js';
import { createExpense, getMainCurrency } from '../service.js';

type Action<T extends ProposedAction['tool']> = Extract<
  ProposedAction,
  { tool: T }
>;

/** Taux lus avant la transaction : aucun appel réseau pendant qu'elle est ouverte. */
const rates = new WeakMap<object, number>();
async function prepareRate(
  userId: string,
  action: Action<'logExpense'> | Action<'addSavings'>,
): Promise<number> {
  const known = rates.get(action);
  if (known !== undefined) return known;
  const rate = await getRate(
    action.args.date,
    action.args.currency,
    await getMainCurrency(userId),
  );
  rates.set(action, rate);
  return rate;
}

/** Outils du dump du module Budget. */
export const budgetDumpTools: ModuleDumpTools = {
  logExpense: {
    // Avant la transaction : le taux du jour est récupéré (et mis en cache).
    prepare: async (ctx, action: Action<'logExpense'>) => {
      await prepareRate(ctx.userId, action);
      return action;
    },
    execute: async (tx, ctx, action: Action<'logExpense'>) => {
      const a = action.args;
      const rate = await prepareRate(ctx.userId, action);
      await createExpense(
        ctx.userId,
        {
          date: a.date,
          kind: a.kind,
          amount: a.amount,
          currency: a.currency,
          category: a.category,
          label: a.label,
          source: 'DUMP',
          tripId: a.tripId,
          rate,
        },
        tx,
      );
    },
  },
  addSavings: {
    prepare: async (ctx, action: Action<'addSavings'>) => {
      await prepareRate(ctx.userId, action);
      return action;
    },
    execute: async (tx, ctx, action: Action<'addSavings'>) => {
      const a = action.args;
      const rate = await prepareRate(ctx.userId, action);
      let goalId = a.goalId;
      if (goalId) {
        const owned = await tx.savingsGoal.findFirst({
          where: { id: goalId, userId: ctx.userId },
          select: { id: true },
        });
        goalId = owned?.id ?? null;
      }
      // Objectif inconnu : créé sans montant cible (à compléter sur la page Budget).
      if (!goalId)
        goalId = (
          await tx.savingsGoal.create({
            data: {
              userId: ctx.userId,
              name: a.goal.slice(0, 80),
              targetMinor: 0,
            },
          })
        ).id;
      await tx.savingsDeposit.create({
        data: {
          goalId,
          amountMinor: Math.round(toMinor(a.amount) * rate),
          date: dayToDbDate(a.date),
          source: 'DUMP',
        },
      });
    },
  },
};

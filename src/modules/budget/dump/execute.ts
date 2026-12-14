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

/** Outils du dump du module Budget. */
export const budgetDumpTools: ModuleDumpTools = {
  logExpense: {
    // Avant la transaction : le taux du jour est récupéré (et mis en cache).
    prepare: async (ctx, action: Action<'logExpense'>) => {
      await getRate(
        action.args.date,
        action.args.currency,
        await getMainCurrency(ctx.userId),
      );
      return action;
    },
    execute: async (tx, ctx, action: Action<'logExpense'>) => {
      const a = action.args;
      const rate = await getRate(
        a.date,
        a.currency,
        await getMainCurrency(ctx.userId, tx),
      );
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
      await getRate(
        action.args.date,
        action.args.currency,
        await getMainCurrency(ctx.userId),
      );
      return action;
    },
    execute: async (tx, ctx, action: Action<'addSavings'>) => {
      const a = action.args;
      const mainCurrency = await getMainCurrency(ctx.userId, tx);
      const rate = await getRate(a.date, a.currency, mainCurrency);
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

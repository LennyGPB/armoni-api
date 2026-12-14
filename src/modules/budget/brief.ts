import { prisma } from '../../prisma/client.js';

import type { BriefContext, BriefSection } from '../types.js';
import { monthOf } from './periods.js';
import { savingsProgress } from './savings.js';
import { chargeDay } from './subscriptions.js';
import { getWeekEnvelope } from './service.js';

/** Faits Budget du brief : enveloppe de la semaine, abonnement prélevé aujourd'hui, objectif principal. */
export async function budgetBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const [week, subscriptions, goal] = await Promise.all([
    getWeekEnvelope(ctx.userId, ctx.date),
    prisma.subscription.findMany({
      where: { userId: ctx.userId, active: true },
      select: { name: true, amountMinor: true, dayOfMonth: true },
    }),
    prisma.savingsGoal.findFirst({
      where: { userId: ctx.userId, archived: false, targetMinor: { gt: 0 } },
      orderBy: { createdAt: 'asc' },
      select: {
        name: true,
        targetMinor: true,
        deadline: true,
        deposits: { select: { amountMinor: true } },
      },
    }),
  ]);
  const today = subscriptions.find(
    (s) => chargeDay(monthOf(ctx.date), s.dayOfMonth) === ctx.date,
  );
  const progress = goal
    ? savingsProgress(
        goal.deposits.reduce((sum, d) => sum + d.amountMinor, 0),
        goal.targetMinor,
        goal.deadline ? goal.deadline.toISOString().slice(0, 10) : null,
        ctx.date,
      )
    : null;
  if (!week.envelope && !today && !progress && week.spent === 0) return null;
  return {
    module: 'BUDGET',
    priority:
      week.envelope?.level === 'over' || week.envelope?.level === 'warning'
        ? 2
        : 1,
    facts: {
      currency: week.mainCurrency,
      spentThisWeek: week.spent / 100,
      weekEnvelope: week.envelope ? week.envelope.amount / 100 : null,
      weekEnvelopeLeft: week.envelope ? week.envelope.left / 100 : null,
      weekEnvelopePercent: week.envelope
        ? Math.round(week.envelope.ratio * 100)
        : null,
      subscriptionToday: today?.name ?? null,
      subscriptionTodayAmount: today ? today.amountMinor / 100 : null,
      savingsGoal: goal?.name ?? null,
      savingsPercent: progress ? Math.round(progress.ratio * 100) : null,
      savingsPerMonthNeeded: progress?.perMonth
        ? progress.perMonth / 100
        : null,
    },
  };
}

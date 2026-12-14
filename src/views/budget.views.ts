import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { getMonthSummary } from '../modules/budget/ai/summary.js';
import { periodRange } from '../modules/budget/periods.js';
import {
  getBudgetOverview,
  getExpenses,
  getMainCurrency,
} from '../modules/budget/service.js';
import { signed } from '../modules/budget/totals.js';
import { BUDGET_CATEGORIES } from '../modules/budget/types.js';

const pageQuery = z.strictObject({
  period: z.enum(['week', 'month']).optional(),
});
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const categorySchema = z.enum(BUDGET_CATEGORIES);

/** Montant en unités → centimes (les chiffres du résumé sont en unités). */
const minor = (value: number) => Math.round(value * 100);

/**
 * Lectures du module Budget (miroir des pages /budget de fluid-web).
 * Écritures : /rpc/budget/<action> (addExpense, updateExpense, saveEnvelope…).
 */
@Controller('views/budget')
export class BudgetViews {
  /** Semaine ou mois en cours : totaux, enveloppe, dépenses, épargne, abonnements. */
  @Get()
  async page(
    @CurrentUserId() userId: string,
    @Query({ schema: pageQuery }) query: z.infer<typeof pageQuery>,
  ) {
    const clock = await getUserClock(userId);
    const overview = await getBudgetOverview(
      clock,
      query.period === 'month' ? 'MONTH' : 'WEEK',
    );
    return { today: clock.today, ...overview };
  }

  /** Résumé du mois : chiffres calculés + phrases de l'IA (mises en cache). */
  @Get('month/:month')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async month(
    @CurrentUserId() userId: string,
    @Param('month', { schema: monthSchema }) month: string,
  ) {
    const clock = await getUserClock(userId);
    const currency = await getMainCurrency(userId);
    const { figures, text } = await getMonthSummary(
      userId,
      month,
      currency,
      clock.today,
    );
    return {
      month,
      currency,
      text,
      total: minor(figures.total),
      previousTotal: minor(figures.previousTotal),
      changePercent: figures.changePercent,
      expenseCount: figures.expenseCount,
      biggest: figures.biggest
        ? {
            label: figures.biggest.label,
            amount: minor(figures.biggest.amount),
          }
        : null,
      categories: figures.categories.map((c) => ({
        name: c.name,
        amount: minor(c.amount),
        sharePercent: c.sharePercent,
      })),
    };
  }

  /** Une catégorie sur le mois en cours : total et dépenses. */
  @Get('category/:category')
  async category(
    @CurrentUserId() userId: string,
    @Param('category', { schema: categorySchema })
    category: (typeof BUDGET_CATEGORIES)[number],
  ) {
    const clock = await getUserClock(userId);
    const [currency, expenses] = await Promise.all([
      getMainCurrency(userId),
      getExpenses(userId, periodRange('MONTH', clock.today)),
    ]);
    const lines = expenses.filter((e) => e.category === category);
    return {
      today: clock.today,
      category,
      currency,
      total: Math.max(
        0,
        lines.reduce((sum, e) => sum + signed(e), 0),
      ),
      expenses: lines,
    };
  }
}

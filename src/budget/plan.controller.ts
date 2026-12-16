import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import {
  periodRange,
  daysInMonth,
  monthOf,
} from '../modules/budget/periods.js';
import { getExpenses, getMainCurrency } from '../modules/budget/service.js';
import { signed } from '../modules/budget/totals.js';
import { prisma } from '../prisma/client.js';

const idSchema = z.string().min(1).max(40);
const amount = z.number().positive().max(10_000_000);
const label = z.string().trim().min(1).max(80);

const incomeSchema = z.strictObject({
  label,
  amount,
  dayOfMonth: z.number().int().min(1).max(31),
  recurring: z.boolean(),
});
const incomePatch = incomeSchema.partial();
const purchaseSchema = z.strictObject({ label, amount });
const purchasePatch = z.strictObject({
  label: label.optional(),
  amount: amount.optional(),
  checked: z.boolean().optional(),
});
const paidSchema = z.strictObject({ paid: z.boolean() });

const toMinor = (value: number) => Math.round(value * 100);

/** Jour réel d'un mois (31 → dernier jour des mois courts). */
const dayIn = (month: string, day: number) => Math.min(day, daysInMonth(month));

/**
 * Budget du mois, façon « plan » : abonnements (payés ou non), revenus, achats prévus,
 * dépenses. Solde prévu (fin du mois) et disponible (maintenant) calculés ici.
 * Abonnements : création / arrêt via /rpc/budget/saveSubscription et stopSubscription.
 */
@Controller()
export class BudgetPlanController {
  @Get('views/budget/plan')
  async plan(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const today = clock.today;
    const month = monthOf(today);
    const day = Number(today.slice(8, 10));
    const [currency, subs, incomes, purchases, expenses] = await Promise.all([
      getMainCurrency(userId),
      prisma.subscription.findMany({
        where: { userId, active: true },
        orderBy: [{ dayOfMonth: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          name: true,
          amountMinor: true,
          currency: true,
          dayOfMonth: true,
          category: true,
          paidMonth: true,
        },
      }),
      prisma.income.findMany({
        where: {
          userId,
          OR: [{ recurring: true }, { recurring: false, month }],
        },
        orderBy: [{ dayOfMonth: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.plannedPurchase.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      getExpenses(userId, periodRange('MONTH', today)),
    ]);

    // « Payé » : coché à la main pour le mois (remis à zéro chaque mois), indépendant
    // du prélèvement automatique des stats du Budget. Seuls les abonnements actifs comptent.
    const subscriptions = subs.map((s) => ({
      id: s.id,
      name: s.name,
      amountMinor: s.amountMinor,
      currency: s.currency,
      dayOfMonth: s.dayOfMonth,
      category: s.category,
      paid: s.paidMonth === month,
    }));
    const subsTotal = subs.reduce((sum, s) => sum + s.amountMinor, 0);
    const subsPaid = subscriptions
      .filter((s) => s.paid)
      .reduce((sum, s) => sum + s.amountMinor, 0);

    const incomeRows = incomes.map((i) => ({
      id: i.id,
      label: i.label,
      amountMinor: i.amountMinor,
      dayOfMonth: i.dayOfMonth,
      recurring: i.recurring,
      received: dayIn(month, i.dayOfMonth) <= day,
    }));
    const incomeTotal = incomeRows.reduce((sum, i) => sum + i.amountMinor, 0);
    const incomeReceived = incomeRows
      .filter((i) => i.received)
      .reduce((sum, i) => sum + i.amountMinor, 0);

    const purchasesChecked = purchases
      .filter((p) => p.checked)
      .reduce((sum, p) => sum + p.amountMinor, 0);

    // Dépenses du mois hors abonnements (déjà comptés à part).
    const spending = expenses.filter((e) => e.source !== 'SUBSCRIPTION');
    const spent = spending.reduce((sum, e) => sum + signed(e), 0);

    return {
      today,
      month,
      currency,
      subscriptions,
      incomes: incomeRows,
      purchases: purchases.map((p) => ({
        id: p.id,
        label: p.label,
        amountMinor: p.amountMinor,
        checked: p.checked,
      })),
      expenses: spending
        .slice()
        .sort((a, b) => (a.date < b.date ? 1 : -1))
        .slice(0, 30),
      totals: {
        subsTotal,
        subsPaid,
        subsLeft: Math.max(0, subsTotal - subsPaid),
        incomeTotal,
        incomeReceived,
        purchasesChecked,
        spent,
        forecast: incomeTotal - subsTotal - purchasesChecked - spent,
        available: incomeReceived - subsPaid - spent,
      },
    };
  }

  // ─── Abonnements : payé ce mois-ci ─────────────────────────

  @Post('budget/subscriptions/:id/paid')
  @HttpCode(204)
  async setPaid(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: paidSchema }) body: z.infer<typeof paidSchema>,
  ) {
    const { today } = await getUserClock(userId);
    const { count } = await prisma.subscription.updateMany({
      where: { id, userId, active: true },
      data: { paidMonth: body.paid ? monthOf(today) : null },
    });
    if (count === 0) throw new NotFoundException('not_found');
  }

  // ─── Revenus ───────────────────────────────────────────────

  @Post('budget/incomes')
  async addIncome(
    @CurrentUserId() userId: string,
    @Body({ schema: incomeSchema }) body: z.infer<typeof incomeSchema>,
  ) {
    const [{ today }, currency] = await Promise.all([
      getUserClock(userId),
      getMainCurrency(userId),
    ]);
    const row = await prisma.income.create({
      data: {
        userId,
        label: body.label,
        amountMinor: toMinor(body.amount),
        currency,
        dayOfMonth: body.dayOfMonth,
        recurring: body.recurring,
        month: body.recurring ? null : monthOf(today),
      },
      select: { id: true },
    });
    return row;
  }

  @Patch('budget/incomes/:id')
  @HttpCode(204)
  async updateIncome(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: incomePatch }) body: z.infer<typeof incomePatch>,
  ) {
    const { today } = await getUserClock(userId);
    const { count } = await prisma.income.updateMany({
      where: { id, userId },
      data: {
        label: body.label,
        amountMinor:
          body.amount === undefined ? undefined : toMinor(body.amount),
        dayOfMonth: body.dayOfMonth,
        recurring: body.recurring,
        month:
          body.recurring === undefined
            ? undefined
            : body.recurring
              ? null
              : monthOf(today),
      },
    });
    if (count === 0) throw new NotFoundException('not_found');
  }

  @Delete('budget/incomes/:id')
  @HttpCode(204)
  async deleteIncome(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    await prisma.income.deleteMany({ where: { id, userId } });
  }

  // ─── Achats prévus ─────────────────────────────────────────

  @Post('budget/purchases')
  async addPurchase(
    @CurrentUserId() userId: string,
    @Body({ schema: purchaseSchema }) body: z.infer<typeof purchaseSchema>,
  ) {
    const currency = await getMainCurrency(userId);
    return prisma.plannedPurchase.create({
      data: {
        userId,
        label: body.label,
        amountMinor: toMinor(body.amount),
        currency,
      },
      select: { id: true },
    });
  }

  @Patch('budget/purchases/:id')
  @HttpCode(204)
  async updatePurchase(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: purchasePatch }) body: z.infer<typeof purchasePatch>,
  ) {
    const { count } = await prisma.plannedPurchase.updateMany({
      where: { id, userId },
      data: {
        label: body.label,
        amountMinor:
          body.amount === undefined ? undefined : toMinor(body.amount),
        checked: body.checked,
      },
    });
    if (count === 0) throw new NotFoundException('not_found');
  }

  @Delete('budget/purchases/:id')
  @HttpCode(204)
  async deletePurchase(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    await prisma.plannedPurchase.deleteMany({ where: { id, userId } });
  }

  /** Vide la liste des achats prévus (un bouton). */
  @Post('budget/purchases/reset')
  @HttpCode(204)
  async resetPurchases(@CurrentUserId() userId: string) {
    await prisma.plannedPurchase.deleteMany({ where: { userId } });
  }
}

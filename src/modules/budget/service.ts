import type { Prisma } from '../../generated/prisma/client.js';
import type { UserClock } from '../../daily/clock.js';
import {
  dayToDbDate,
  dbDateToDay,
  shiftDay,
  type LocalDay,
} from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import { readBudgetCurrency } from '../registry.js';

import {
  envelopeStatus,
  suggestEnvelopes,
  type EnvelopeStatus,
  type EnvelopeSuggestion,
} from './envelopes.js';
import { getRate } from './fx.server.js';
import { merchantKey } from './merchant.js';
import { convertMinor, toMinor } from './money.js';
import { monthOf, periodRange, previousRange, type Range } from './periods.js';
import { savingsProgress, type SavingsProgress } from './savings.js';
import {
  chargeDay,
  detectRecurring,
  dueChargeMonths,
  labelKey,
  type RecurringCandidate,
} from './subscriptions.js';
import {
  change,
  periodTotals,
  signed,
  type ExpenseLine,
  type PeriodTotals,
} from './totals.js';
import type { BudgetCategory, BudgetPeriodKey } from './types.js';

type Db = Prisma.TransactionClient | typeof prisma;

/** Devise principale : celle du module Budget, sinon EUR. */
export async function getMainCurrency(
  userId: string,
  db: Db = prisma,
): Promise<string> {
  const row = await db.userModule.findUnique({
    where: { userId_key: { userId, key: 'BUDGET' } },
    select: { settings: true },
  });
  return readBudgetCurrency(row?.settings) ?? 'EUR';
}

// ─── Écritures ───────────────────────────────────────────────

export type ExpenseInput = {
  date: LocalDay;
  kind: 'EXPENSE' | 'REFUND';
  amount: number;
  currency: string;
  category: BudgetCategory;
  label: string;
  source: 'DUMP' | 'MANUAL' | 'SUBSCRIPTION';
  tripId?: string | null;
  subscriptionId?: string | null;
  chargeMonth?: string | null;
  /** Taux déjà calculé (préparation du dump, hors transaction). */
  rate?: number;
};

/** Enregistre une dépense (convertie dans la devise principale au taux du jour de la dépense). */
export async function createExpense(
  userId: string,
  input: ExpenseInput,
  db: Db = prisma,
) {
  const mainCurrency = await getMainCurrency(userId, db);
  const rate =
    input.rate ?? (await getRate(input.date, input.currency, mainCurrency));
  const amountMinor = toMinor(input.amount);
  return db.expense.create({
    data: {
      userId,
      date: dayToDbDate(input.date),
      kind: input.kind,
      amountMinor,
      currency: input.currency,
      mainMinor: convertMinor(amountMinor, rate),
      mainCurrency,
      rate,
      category: input.category,
      label: input.label.slice(0, 120),
      merchantKey: merchantKey(input.label),
      source: input.source,
      tripId: input.tripId ?? null,
      subscriptionId: input.subscriptionId ?? null,
      chargeMonth: input.chargeMonth ?? null,
    },
    select: { id: true },
  });
}

/** Retient la catégorie choisie pour un commerçant (appliquée aux prochaines dépenses dumpées). */
export async function learnMerchant(
  userId: string,
  label: string,
  category: BudgetCategory,
  db: Db = prisma,
) {
  const key = merchantKey(label);
  if (!key) return;
  await db.merchantCategory.upsert({
    where: { userId_merchantKey: { userId, merchantKey: key } },
    create: { userId, merchantKey: key, category },
    update: { category },
  });
}

/** Prélèvements d'abonnements dus (créés une seule fois par mois, idempotent). */
export async function ensureSubscriptionCharges(
  userId: string,
  today: LocalDay,
) {
  const subscriptions = await prisma.subscription.findMany({
    where: { userId, active: true },
    select: {
      id: true,
      name: true,
      amountMinor: true,
      currency: true,
      dayOfMonth: true,
      category: true,
      startMonth: true,
    },
  });
  const due = subscriptions
    .map((sub) => ({
      sub,
      months: dueChargeMonths(sub.startMonth, sub.dayOfMonth, today),
    }))
    .filter(({ months }) => months.length > 0);
  if (due.length === 0) return;
  // Une seule lecture pour tous les abonnements (appelé à chaque affichage du budget).
  const existing = await prisma.expense.findMany({
    where: {
      subscriptionId: { in: due.map(({ sub }) => sub.id) },
      chargeMonth: { in: [...new Set(due.flatMap(({ months }) => months))] },
    },
    select: { subscriptionId: true, chargeMonth: true },
  });
  const done = new Set(
    existing.map((e) => `${e.subscriptionId}:${e.chargeMonth}`),
  );
  for (const { sub, months } of due) {
    for (const month of months.filter((m) => !done.has(`${sub.id}:${m}`))) {
      await createExpense(userId, {
        date: chargeDay(month, sub.dayOfMonth),
        kind: 'EXPENSE',
        amount: sub.amountMinor / 100,
        currency: sub.currency,
        category: sub.category,
        label: sub.name,
        source: 'SUBSCRIPTION',
        subscriptionId: sub.id,
        chargeMonth: month,
      }).catch(() => undefined); // Course avec un autre affichage : l'unicité protège.
    }
  }
}

// ─── Lecture ─────────────────────────────────────────────────

export type ExpenseView = ExpenseLine & {
  amountMinor: number;
  currency: string;
  source: 'DUMP' | 'MANUAL' | 'SUBSCRIPTION';
};

export async function getExpenses(
  userId: string,
  range: Range,
): Promise<ExpenseView[]> {
  const rows = await prisma.expense.findMany({
    where: {
      userId,
      date: { gte: dayToDbDate(range.from), lte: dayToDbDate(range.to) },
    },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      date: true,
      kind: true,
      mainMinor: true,
      amountMinor: true,
      currency: true,
      category: true,
      label: true,
      source: true,
    },
  });
  return rows.map((r) => ({ ...r, date: dbDateToDay(r.date) }));
}

export type EnvelopeView = {
  id: string;
  period: BudgetPeriodKey;
  category: BudgetCategory | null;
  status: EnvelopeStatus;
};

export type GoalView = {
  id: string;
  name: string;
  deadline: LocalDay | null;
  tripId: string | null;
  progress: SavingsProgress;
};

export type SubscriptionView = {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  dayOfMonth: number;
  category: BudgetCategory;
  /** Prélevé aujourd'hui. */
  today: boolean;
};

export type BudgetOverview = {
  mainCurrency: string;
  period: BudgetPeriodKey;
  range: Range;
  totals: PeriodTotals;
  previousTotal: number;
  change: number | null;
  /** Enveloppe globale de la période, s'il y en a une. */
  envelope: EnvelopeView | null;
  categoryEnvelopes: EnvelopeView[];
  suggestions: EnvelopeSuggestion[];
  expenses: ExpenseView[];
  goals: GoalView[];
  subscriptions: SubscriptionView[];
  subscriptionsMonthly: number;
  recurring: RecurringCandidate[];
};

/** Vue complète du module pour la semaine ou le mois en cours. */
export async function getBudgetOverview(
  clock: UserClock,
  period: BudgetPeriodKey,
): Promise<BudgetOverview> {
  const { userId, today } = clock;
  await ensureSubscriptionCharges(userId, today);
  const range = periodRange(period, today);
  const previous = previousRange(period, today);
  const history = { from: shiftDay(today, -120), to: today };
  const [mainCurrency, all, envelopes, goals, subscriptions] =
    await Promise.all([
      getMainCurrency(userId),
      getExpenses(userId, {
        from: history.from < previous.from ? history.from : previous.from,
        to: range.to,
      }),
      prisma.budgetEnvelope.findMany({
        where: { userId },
        select: { id: true, period: true, category: true, amountMinor: true },
      }),
      prisma.savingsGoal.findMany({
        where: { userId, archived: false },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          targetMinor: true,
          deadline: true,
          tripId: true,
          deposits: { select: { amountMinor: true } },
        },
      }),
      prisma.subscription.findMany({
        where: { userId, active: true },
        orderBy: { dayOfMonth: 'asc' },
        select: {
          id: true,
          name: true,
          amountMinor: true,
          currency: true,
          dayOfMonth: true,
          category: true,
        },
      }),
    ]);

  const totals = periodTotals(all, range, 5);
  const previousTotal = periodTotals(all, previous).total;
  const spentIn = (env: {
    period: BudgetPeriodKey;
    category: BudgetCategory | null;
  }) => {
    const r = periodRange(env.period, today);
    return all
      .filter(
        (e) =>
          e.date >= r.from &&
          e.date <= r.to &&
          (env.category === null || e.category === env.category),
      )
      .reduce((sum, e) => sum + signed(e), 0);
  };
  const views: EnvelopeView[] = envelopes.map((env) => ({
    id: env.id,
    period: env.period,
    category: env.category,
    status: envelopeStatus(Math.max(0, spentIn(env)), env.amountMinor),
  }));
  const knownKeys = subscriptions.map((s) => labelKey(s.name));

  return {
    mainCurrency,
    period,
    range,
    totals,
    previousTotal,
    change: change(totals.total, previousTotal),
    envelope:
      views.find((v) => v.category === null && v.period === period) ??
      views.find((v) => v.category === null) ??
      null,
    categoryEnvelopes: views.filter((v) => v.category !== null),
    suggestions: envelopes.length === 0 ? suggestEnvelopes(all, today) : [],
    expenses: all.filter((e) => e.date >= range.from && e.date <= range.to),
    goals: goals.map((g) => {
      const deadline = g.deadline ? dbDateToDay(g.deadline) : null;
      return {
        id: g.id,
        name: g.name,
        deadline,
        tripId: g.tripId,
        progress: savingsProgress(
          g.deposits.reduce((sum, d) => sum + d.amountMinor, 0),
          g.targetMinor,
          deadline,
          today,
        ),
      };
    }),
    subscriptions: subscriptions.map((s) => ({
      ...s,
      today: chargeDay(monthOf(today), s.dayOfMonth) === today,
    })),
    subscriptionsMonthly: subscriptions.reduce(
      (sum, s) => sum + s.amountMinor,
      0,
    ),
    recurring: detectRecurring(all, knownKeys),
  };
}

/** Dépensé sur l'enveloppe de la semaine (brief, accueil). */
export async function getWeekEnvelope(userId: string, today: LocalDay) {
  const range = periodRange('WEEK', today);
  const [mainCurrency, expenses, envelope] = await Promise.all([
    getMainCurrency(userId),
    getExpenses(userId, range),
    prisma.budgetEnvelope.findFirst({
      where: { userId, category: null, period: 'WEEK' },
      select: { amountMinor: true },
    }),
  ]);
  const spent = Math.max(
    0,
    expenses.reduce((sum, e) => sum + signed(e), 0),
  );
  return {
    mainCurrency,
    spent,
    envelope: envelope ? envelopeStatus(spent, envelope.amountMinor) : null,
  };
}

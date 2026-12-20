import { revalidatePath } from '../../rpc/next.js';
import { z } from 'zod';

import { auth } from '../../rpc/next.js';
import { getUserClock } from '../../daily/clock.js';
import { dayToDbDate, isLocalDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';

import { getRate } from './fx.server.js';
import { convertMinor, toMinor } from './money.js';
import { monthOf } from './periods.js';
import { createExpense, getMainCurrency, learnMerchant } from './service.js';
import { BUDGET_CATEGORIES } from './types.js';

export type BudgetActionResult =
  { ok: true } | { ok: false; error: 'unauthorized' | 'invalid' };

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

function refresh() {
  revalidatePath('/');
  revalidatePath('/budget', 'layout');
}

const id = z.string().min(1).max(64);
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/);
const day = z.string().refine(isLocalDay);

const expenseSchema = z.object({
  kind: z.enum(['EXPENSE', 'REFUND']),
  amount: z.number().positive().max(1_000_000),
  currency,
  category: z.enum(BUDGET_CATEGORIES),
  label: z.string().trim().min(1).max(120),
  date: day,
});

/** Ajout manuel d'une dépense (ou d'un remboursement). */
export async function addExpense(input: unknown): Promise<BudgetActionResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  const parsed = expenseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  await createExpense(uid, { ...parsed.data, source: 'MANUAL' });
  refresh();
  return { ok: true };
}

/** Modification d'une dépense ; un changement de catégorie est retenu pour ce commerçant. */
export async function updateExpense(
  expenseId: unknown,
  input: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  if (!uid) return { ok: false, error: 'unauthorized' };
  const parsedId = id.safeParse(expenseId);
  const parsed = expenseSchema.safeParse(input);
  if (!parsedId.success || !parsed.success)
    return { ok: false, error: 'invalid' };
  const existing = await prisma.expense.findFirst({
    where: { id: parsedId.data, userId: uid },
    select: { category: true, mainCurrency: true },
  });
  if (!existing) return { ok: false, error: 'invalid' };
  const rate = await getRate(
    parsed.data.date,
    parsed.data.currency,
    existing.mainCurrency,
  );
  const amountMinor = toMinor(parsed.data.amount);
  await prisma.expense.update({
    where: { id: parsedId.data },
    data: {
      kind: parsed.data.kind,
      amountMinor,
      currency: parsed.data.currency,
      mainMinor: convertMinor(amountMinor, rate),
      rate,
      category: parsed.data.category,
      label: parsed.data.label,
      date: dayToDbDate(parsed.data.date),
    },
  });
  if (existing.category !== parsed.data.category)
    await learnMerchant(uid, parsed.data.label, parsed.data.category);
  refresh();
  return { ok: true };
}

export async function deleteExpense(
  expenseId: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = id.safeParse(expenseId);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  await prisma.expense.deleteMany({ where: { id: parsed.data, userId: uid } });
  refresh();
  return { ok: true };
}

const envelopeSchema = z.object({
  period: z.enum(['WEEK', 'MONTH']),
  category: z.enum(BUDGET_CATEGORIES).nullable(),
  amount: z.number().positive().max(1_000_000),
});

/** Crée ou met à jour une enveloppe (une seule par période et par catégorie). */
export async function saveEnvelope(
  input: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = envelopeSchema.safeParse(input);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const { period, category, amount } = parsed.data;
  const existing = await prisma.budgetEnvelope.findFirst({
    where: { userId: uid, period, category },
    select: { id: true },
  });
  if (existing)
    await prisma.budgetEnvelope.update({
      where: { id: existing.id },
      data: { amountMinor: toMinor(amount) },
    });
  else
    await prisma.budgetEnvelope.create({
      data: { userId: uid, period, category, amountMinor: toMinor(amount) },
    });
  refresh();
  return { ok: true };
}

export async function deleteEnvelope(
  envelopeId: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = id.safeParse(envelopeId);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  await prisma.budgetEnvelope.deleteMany({
    where: { id: parsed.data, userId: uid },
  });
  refresh();
  return { ok: true };
}

const subscriptionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  amount: z.number().positive().max(100_000),
  currency,
  dayOfMonth: z.number().int().min(1).max(31),
  category: z.enum(BUDGET_CATEGORIES),
});

/** Déclare un abonnement : compté automatiquement chaque mois à partir de celui-ci. */
export async function saveSubscription(
  subscriptionId: unknown,
  input: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = subscriptionSchema.safeParse(input);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const { amount, ...rest } = parsed.data;
  const data = { ...rest, amountMinor: toMinor(amount) };
  const parsedId = id.nullable().safeParse(subscriptionId ?? null);
  if (!parsedId.success) return { ok: false, error: 'invalid' };
  if (parsedId.data) {
    await prisma.subscription.updateMany({
      where: { id: parsedId.data, userId: uid },
      data,
    });
  } else {
    const clock = await getUserClock(uid);
    await prisma.subscription.create({
      data: { ...data, userId: uid, startMonth: monthOf(clock.today) },
    });
  }
  refresh();
  return { ok: true };
}

export async function stopSubscription(
  subscriptionId: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = id.safeParse(subscriptionId);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  await prisma.subscription.updateMany({
    where: { id: parsed.data, userId: uid },
    data: { active: false },
  });
  refresh();
  return { ok: true };
}

const goalSchema = z.object({
  name: z.string().trim().min(1).max(80),
  target: z.number().positive().max(10_000_000),
  deadline: day.nullable(),
});

export async function saveGoal(
  goalId: unknown,
  input: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = goalSchema.safeParse(input);
  const parsedId = id.nullable().safeParse(goalId ?? null);
  if (!uid || !parsed.success || !parsedId.success)
    return { ok: false, error: 'invalid' };
  const data = {
    name: parsed.data.name,
    targetMinor: toMinor(parsed.data.target),
    deadline: parsed.data.deadline ? dayToDbDate(parsed.data.deadline) : null,
  };
  if (parsedId.data)
    await prisma.savingsGoal.updateMany({
      where: { id: parsedId.data, userId: uid },
      data,
    });
  else await prisma.savingsGoal.create({ data: { ...data, userId: uid } });
  refresh();
  return { ok: true };
}

export async function archiveGoal(
  goalId: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = id.safeParse(goalId);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  await prisma.savingsGoal.updateMany({
    where: { id: parsed.data, userId: uid },
    data: { archived: true },
  });
  refresh();
  return { ok: true };
}

/** Ajout manuel d'une somme mise de côté (dans la devise principale). */
export async function addDeposit(
  goalId: unknown,
  amount: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsedId = id.safeParse(goalId);
  const parsedAmount = z.number().positive().max(10_000_000).safeParse(amount);
  if (!uid || !parsedId.success || !parsedAmount.success)
    return { ok: false, error: 'invalid' };
  const goal = await prisma.savingsGoal.findFirst({
    where: { id: parsedId.data, userId: uid },
    select: { id: true },
  });
  if (!goal) return { ok: false, error: 'invalid' };
  const clock = await getUserClock(uid);
  await prisma.savingsDeposit.create({
    data: {
      goalId: goal.id,
      amountMinor: toMinor(parsedAmount.data),
      date: dayToDbDate(clock.today),
      source: 'MANUAL',
    },
  });
  refresh();
  return { ok: true };
}

/** Une dépense qui revient chaque mois devient un abonnement (compté à partir du mois prochain). */
export async function acceptRecurring(
  input: unknown,
): Promise<BudgetActionResult> {
  const uid = await userId();
  const parsed = z
    .object({
      label: z.string().trim().min(1).max(80),
      amountMinor: z.number().int().positive().max(100_000_000),
      dayOfMonth: z.number().int().min(1).max(31),
    })
    .safeParse(input);
  if (!uid || !parsed.success) return { ok: false, error: 'invalid' };
  const [clock, mainCurrency] = await Promise.all([
    getUserClock(uid),
    getMainCurrency(uid),
  ]);
  const next = new Date(`${monthOf(clock.today)}-01T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  await prisma.subscription.create({
    data: {
      userId: uid,
      name: parsed.data.label,
      amountMinor: parsed.data.amountMinor,
      currency: mainCurrency,
      dayOfMonth: parsed.data.dayOfMonth,
      startMonth: next.toISOString().slice(0, 7),
    },
  });
  refresh();
  return { ok: true };
}

import { generateText, Output } from 'ai';
import { z } from 'zod';

import { CATEGORY_LABELS } from '../../../common/category-labels.js';
import { recordAiCall } from '../../../ai/calls.js';
import { aiModel } from '../../../ai/ai.js';
import { env } from '../../../config/env.js';
import { getUserContext } from '../../../ai/context.js';
import { classifyAiError } from '../../../ai/ai.js';
import { summarizeUsage } from '../../../ai/ai.js';
import { allowRequest } from '../../../common/rate-limit.js';
import { prisma } from '../../../prisma/client.js';

import { periodTotals, change } from '../totals.js';
import { getExpenses } from '../service.js';
import { daysInMonth, shiftMonth } from '../periods.js';

/** Chiffres du mois (calculés), seule source autorisée pour le résumé. */
export type MonthFigures = {
  month: string;
  currency: string;
  total: number;
  previousTotal: number;
  changePercent: number | null;
  categories: { name: string; amount: number; sharePercent: number }[];
  biggest: { label: string; amount: number } | null;
  expenseCount: number;
};

const rangeOf = (month: string) => ({
  from: `${month}-01`,
  to: `${month}-${String(daysInMonth(month)).padStart(2, '0')}`,
});

export async function monthFigures(
  userId: string,
  month: string,
  currency: string,
  locale: 'fr' | 'en',
): Promise<MonthFigures> {
  const labels = CATEGORY_LABELS[locale];
  const [current, previous] = await Promise.all([
    getExpenses(userId, rangeOf(month)),
    getExpenses(userId, rangeOf(shiftMonth(month, -1))),
  ]);
  const totals = periodTotals(current, rangeOf(month), 1);
  const prevTotal = periodTotals(
    previous,
    rangeOf(shiftMonth(month, -1)),
  ).total;
  return {
    month,
    currency,
    total: totals.total / 100,
    previousTotal: prevTotal / 100,
    changePercent: change(totals.total, prevTotal),
    categories: totals.byCategory.slice(0, 4).map((c) => ({
      name: labels[c.category] ?? c.category,
      amount: Math.round(c.total) / 100,
      sharePercent: Math.round(c.share * 100),
    })),
    biggest: totals.top[0]
      ? { label: totals.top[0].label, amount: totals.top[0].mainMinor / 100 }
      : null,
    expenseCount: current.filter((e) => e.kind === 'EXPENSE').length,
  };
}

/** Nombres autorisés : ceux des chiffres (avec leurs arrondis). */
function allowedNumbers(figures: MonthFigures): Set<string> {
  const set = new Set<string>();
  const add = (value: number | null | undefined) => {
    if (value === null || value === undefined) return;
    for (const v of [
      value,
      Math.round(value),
      Math.abs(value),
      Math.round(Math.abs(value)),
    ])
      set.add(String(Number(v.toFixed(2))));
  };
  [
    figures.total,
    figures.previousTotal,
    figures.changePercent,
    figures.expenseCount,
    figures.biggest?.amount,
  ].forEach(add);
  for (const c of figures.categories) [c.amount, c.sharePercent].forEach(add);
  figures.month.split('-').map(Number).forEach(add);
  return set;
}

/** Tous les nombres du texte viennent-ils des chiffres ? */
export function summaryIsFaithful(
  text: string,
  figures: MonthFigures,
): boolean {
  const allowed = allowedNumbers(figures);
  const numbers =
    text
      .replace(/(\d)[\s\u202f\u00a0](\d{3})/g, '$1$2')
      .match(/\d+(?:[.,]\d+)?/g) ?? [];
  return numbers.every((n) => allowed.has(String(Number(n.replace(',', '.')))));
}

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;

/** Résumé court du mois (2 ou 3 phrases), rédigé uniquement à partir des chiffres ; mis en cache. */
export async function getMonthSummary(
  userId: string,
  month: string,
  currency: string,
  today: string,
): Promise<{ figures: MonthFigures; text: string | null }> {
  const context = await getUserContext(userId);
  const figures = await monthFigures(userId, month, currency, context.locale);
  const cached = await prisma.budgetSummary.findUnique({
    where: { userId_month: { userId, month } },
  });
  // Mois terminé : résumé figé. Mois en cours : rafraîchi une fois par jour.
  if (
    cached &&
    (month < today.slice(0, 7) ||
      cached.createdAt.toISOString().slice(0, 10) >= today)
  )
    return { figures, text: cached.text };
  if (figures.expenseCount === 0) return { figures, text: null };
  // Échec récent : on ne relance pas l'IA à chaque ouverture de l'écran.
  const retry = `budget-summary:${userId}:${month}`;
  if (!allowRequest(retry, 2, 60 * 60_000))
    return { figures, text: cached?.text ?? null };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const started = performance.now();
    try {
      const result = await generateText({
        model: aiModel(),
        instructions: `You write a short monthly spending summary for FLUID, a "second brain" app.
Use ONLY the FIGURES (JSON). 2 or 3 sentences, max 60 words, in ${LANGUAGE[context.locale]}, warm and never guilt-tripping.
Numbers: only those present in the figures (amounts in ${currency}, percentages as given). No advice about income, no invented explanation of why.`,
        prompt: JSON.stringify(figures),
        output: Output.object({ schema: z.object({ text: z.string() }) }),
        providerOptions: { anthropic: { effort: 'low' } },
        maxOutputTokens: 400,
        maxRetries: 1,
        timeout: 30_000,
      });
      const aiCallId = await recordAiCall({
        userId,
        kind: 'BUDGET_SUMMARY',
        usage: summarizeUsage(
          result.response.modelId || env().AI_MODEL,
          result.totalUsage,
          performance.now() - started,
        ),
      });
      const text = result.output.text.trim().slice(0, 600);
      if (!summaryIsFaithful(text, figures)) continue;
      await prisma.budgetSummary.upsert({
        where: { userId_month: { userId, month } },
        create: { userId, month, figures, text, aiCallId },
        update: { figures, text, aiCallId, createdAt: new Date() },
      });
      return { figures, text };
    } catch (error) {
      await recordAiCall({
        userId,
        kind: 'BUDGET_SUMMARY',
        error: classifyAiError(error),
      });
      break;
    }
  }
  return { figures, text: cached?.text ?? null };
}

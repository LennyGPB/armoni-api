import { z } from 'zod';

import {
  dateRefSchema,
  isValidLocalDate,
  localTodayString,
  resolveDateRef,
} from '../../../dump/dates.js';

import { BUDGET_CATEGORIES } from '../types.js';

/**
 * Outils du dump propres au module Budget (partie partagée client / serveur).
 * L'exécution (base de données, taux de change) est dans `./execute.ts` (serveur).
 */

export const BUDGET_TOOL_NAMES = ['logExpense', 'addSavings'] as const;
export type BudgetToolName = (typeof BUDGET_TOOL_NAMES)[number];

const CURRENCY_SYMBOLS: Record<string, string> = {
  '€': 'EUR',
  $: 'USD',
  '£': 'GBP',
  '¥': 'JPY',
};

export const budgetToolInputSchemas = {
  logExpense: z.object({
    amount: z
      .number()
      .describe('Amount, as a number (12,50 → 12.5; « 45 balles » → 45).'),
    currency: z
      .string()
      .nullish()
      .describe(
        'ISO 4217 code: € → EUR, $ → USD, £ → GBP, yen → JPY. Null if no currency is stated.',
      ),
    kind: z
      .enum(['expense', 'refund'])
      .nullish()
      .describe(
        '"refund" when the user RECEIVES money back or a one-off payment ("Karim m\'a remboursé 20 €"). Never for a salary.',
      ),
    category: z
      .enum(BUDGET_CATEGORIES)
      .describe(
        'groceries (supermarket), food (restaurants, cafés, takeaway), leisure (outings, cinema, bars), transport, housing (rent, energy, internet, bills), subscriptions, shopping, health, travel, gifts, other.',
      ),
    label: z
      .string()
      .describe(
        'What or where, short, merchant if said: "café", "Carrefour", "Uber".',
      ),
    when: dateRefSchema
      .nullish()
      .describe('When it was spent. Null if not said (the server uses today).'),
  }),
  addSavings: z.object({
    amount: z.number().describe('Amount put aside.'),
    currency: z
      .string()
      .nullish()
      .describe('ISO 4217 code if stated, else null.'),
    goal: z
      .string()
      .describe('The savings goal as said: "Bali", "voiture", "vacances".'),
    when: dateRefSchema.nullish().describe('When. Null if not said.'),
  }),
};

export const BUDGET_TOOL_DESCRIPTIONS: Record<BudgetToolName, string> = {
  logExpense:
    'Money already spent or paid, or money received back (refund, one-off reimbursement). Never a salary or regular income. Not for planned purchases (use addShoppingItem or createTask).',
  addSavings:
    'Money the user PUT ASIDE for a savings goal ("j\'ai mis 100 € de côté pour Bali"). Not a spending.',
};

const text = (max: number) => z.string().trim().min(1).max(max);
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidLocalDate, 'invalid_date');
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/);

export const budgetArgsSchemas = {
  logExpense: z.object({
    amount: z.number().positive().max(1_000_000),
    currency,
    kind: z.enum(['EXPENSE', 'REFUND']).default('EXPENSE'),
    category: z.enum(BUDGET_CATEGORIES),
    label: text(120),
    date: localDate,
    /** Catégorie retenue pour ce commerçant (correction passée) : appliquée par le serveur. */
    learned: z.boolean().default(false),
    /** Voyage en cours auquel la dépense est rattachée (module Voyage). */
    tripId: z.string().max(40).nullable().default(null),
  }),
  addSavings: z.object({
    amount: z.number().positive().max(10_000_000),
    currency,
    goal: text(80),
    date: localDate,
    /** Objectif retrouvé par le serveur (null : il sera créé, sans montant cible). */
    goalId: z.string().max(40).nullable().default(null),
  }),
} as const;

function normalizeCurrency(
  value: string | null | undefined,
  fallback: string,
): string {
  const raw = value?.trim() ?? '';
  if (!raw) return fallback;
  const upper = CURRENCY_SYMBOLS[raw] ?? raw.toUpperCase();
  return /^[A-Z]{3}$/.test(upper) ? upper : fallback;
}

/** Appel brut de l'IA → arguments candidats (validés ensuite par le schéma du cœur du dump). */
export function normalizeBudgetCall(
  tool: BudgetToolName,
  input: unknown,
  ctx: { now: Date; timeZone: string; defaultCurrency: string },
): { tool: BudgetToolName; args: Record<string, unknown> } | null {
  const date = (when: Parameters<typeof resolveDateRef>[0]) =>
    resolveDateRef(when, {
      now: ctx.now,
      timeZone: ctx.timeZone,
      direction: 'past',
    })?.date ?? localTodayString(ctx.now, ctx.timeZone);
  switch (tool) {
    case 'logExpense': {
      const parsed = budgetToolInputSchemas.logExpense.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          amount: Math.round(Math.abs(parsed.data.amount) * 100) / 100,
          currency: normalizeCurrency(
            parsed.data.currency,
            ctx.defaultCurrency,
          ),
          kind: parsed.data.kind === 'refund' ? 'REFUND' : 'EXPENSE',
          category: parsed.data.category,
          label: parsed.data.label,
          date: date(parsed.data.when),
          learned: false,
          tripId: null,
        },
      };
    }
    case 'addSavings': {
      const parsed = budgetToolInputSchemas.addSavings.safeParse(input);
      if (!parsed.success) return null;
      return {
        tool,
        args: {
          amount: Math.round(Math.abs(parsed.data.amount) * 100) / 100,
          currency: normalizeCurrency(
            parsed.data.currency,
            ctx.defaultCurrency,
          ),
          goal: parsed.data.goal,
          date: date(parsed.data.when),
          goalId: null,
        },
      };
    }
  }
}

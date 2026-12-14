import { inRange, type Range } from './periods.js';
import type { BudgetCategory } from './types.js';

/** Dépense (vue minimale pour les calculs), en devise principale. */
export type ExpenseLine = {
  id: string;
  date: string;
  kind: 'EXPENSE' | 'REFUND';
  mainMinor: number;
  category: BudgetCategory;
  label: string;
};

/** Montant signé : une dépense compte, un remboursement vient en déduction. */
export const signed = (e: ExpenseLine) =>
  e.kind === 'REFUND' ? -e.mainMinor : e.mainMinor;

export type PeriodTotals = {
  total: number;
  byCategory: { category: BudgetCategory; total: number; share: number }[];
  top: ExpenseLine[];
};

/** Totaux d'une période : total net, répartition par catégorie (décroissante), plus grosses dépenses. */
export function periodTotals(
  expenses: ExpenseLine[],
  range: Range,
  topCount = 3,
): PeriodTotals {
  const lines = expenses.filter((e) => inRange(e.date, range));
  const total = Math.max(
    0,
    lines.reduce((sum, e) => sum + signed(e), 0),
  );
  const map = new Map<BudgetCategory, number>();
  for (const e of lines)
    map.set(e.category, (map.get(e.category) ?? 0) + signed(e));
  const byCategory = [...map]
    .filter(([, value]) => value > 0)
    .map(([category, value]) => ({
      category,
      total: value,
      share: total > 0 ? value / total : 0,
    }))
    .sort((a, b) => b.total - a.total);
  const top = lines
    .filter((e) => e.kind === 'EXPENSE')
    .sort((a, b) => b.mainMinor - a.mainMinor)
    .slice(0, topCount);
  return { total, byCategory, top };
}

/** Évolution par rapport à la période précédente (null si rien à comparer). */
export function change(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

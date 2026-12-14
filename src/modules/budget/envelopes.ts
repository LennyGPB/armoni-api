import { shiftDay, type LocalDay } from '../../daily/day.js';
import { weekStart } from '../routines/streak.js';

import { inRange } from './periods.js';
import { signed, type ExpenseLine } from './totals.js';
import { ENVELOPE_WARNING, type BudgetCategory } from './types.js';

export type EnvelopeLevel = 'ok' | 'warning' | 'over';

export type EnvelopeStatus = {
  spent: number;
  amount: number;
  ratio: number;
  level: EnvelopeLevel;
  left: number;
};

/** État d'une enveloppe : dépensé, part, reste, niveau d'alerte (doux) à 80 % et au dépassement. */
export function envelopeStatus(spent: number, amount: number): EnvelopeStatus {
  const ratio = amount > 0 ? spent / amount : 0;
  return {
    spent,
    amount,
    ratio,
    left: amount - spent,
    level: ratio > 1 ? 'over' : ratio >= ENVELOPE_WARNING ? 'warning' : 'ok',
  };
}

/** Arrondi « humain » d'une proposition : au 10 € supérieur (au 5 € sous 50 €). */
export function roundSuggestion(minor: number): number {
  const step = minor < 5000 ? 500 : 1000;
  return Math.ceil(minor / step) * step;
}

export type EnvelopeSuggestion = {
  period: 'WEEK' | 'MONTH';
  category: BudgetCategory | null;
  amount: number;
};

/**
 * Sans enveloppe : après 3 semaines complètes de dépenses, propose une enveloppe globale par
 * semaine (moyenne arrondie au-dessus), et une par mois pour la catégorie la plus lourde.
 */
export function suggestEnvelopes(
  expenses: ExpenseLine[],
  today: LocalDay,
): EnvelopeSuggestion[] {
  const thisWeek = weekStart(today);
  const weeks = [1, 2, 3, 4].map((i) => {
    const from = shiftDay(thisWeek, -7 * i);
    return { from, to: shiftDay(from, 6) };
  });
  const totals = weeks.map((range) =>
    expenses
      .filter((e) => inRange(e.date, range))
      .reduce((sum, e) => sum + signed(e), 0),
  );
  const active = totals.filter((total) => total > 0);
  if (active.length < 3) return [];
  const weekly = active.reduce((a, b) => a + b, 0) / active.length;
  const suggestions: EnvelopeSuggestion[] = [
    { period: 'WEEK', category: null, amount: roundSuggestion(weekly) },
  ];

  const span = { from: weeks[weeks.length - 1].from, to: weeks[0].to };
  const byCategory = new Map<BudgetCategory, number>();
  for (const e of expenses.filter((x) => inRange(x.date, span)))
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + signed(e));
  const heaviest = [...byCategory]
    .filter(
      ([category]) => category !== 'housing' && category !== 'subscriptions',
    )
    .sort((a, b) => b[1] - a[1])[0];
  if (heaviest && heaviest[1] > 0) {
    const monthly = (heaviest[1] / active.length) * (52 / 12);
    suggestions.push({
      period: 'MONTH',
      category: heaviest[0],
      amount: roundSuggestion(monthly),
    });
  }
  return suggestions;
}

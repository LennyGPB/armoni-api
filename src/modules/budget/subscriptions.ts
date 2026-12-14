import { daysInMonth, monthOf, shiftMonth } from './periods.js';
import type { ExpenseLine } from './totals.js';

/** Jour de prélèvement réel d'un mois (31 → dernier jour des mois courts). */
export function chargeDay(month: string, dayOfMonth: number): string {
  const day = Math.min(dayOfMonth, daysInMonth(month));
  return `${month}-${String(day).padStart(2, '0')}`;
}

/** Mois à prélever : depuis `startMonth` jusqu'à aujourd'hui, si le jour de prélèvement est passé. */
export function dueChargeMonths(
  startMonth: string,
  dayOfMonth: number,
  today: string,
): string[] {
  const months: string[] = [];
  for (
    let month = startMonth;
    month <= monthOf(today);
    month = shiftMonth(month, 1)
  )
    if (chargeDay(month, dayOfMonth) <= today) months.push(month);
  return months;
}

/** Libellé normalisé pour repérer une dépense qui revient (« Netflix.com » ≈ « netflix »). */
export function labelKey(label: string): string {
  return label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\.(com|fr|net|io)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 2)
    .join(' ');
}

export type RecurringCandidate = {
  key: string;
  label: string;
  amount: number;
  dayOfMonth: number;
  months: number;
};

/**
 * Dépenses qui reviennent chaque mois (même libellé, montant à 10 % près, sur au moins 3 mois
 * différents dont les 2 derniers consécutifs) : à proposer en abonnement.
 */
export function detectRecurring(
  expenses: ExpenseLine[],
  known: string[] = [],
): RecurringCandidate[] {
  const groups = new Map<string, ExpenseLine[]>();
  for (const e of expenses) {
    if (
      e.kind !== 'EXPENSE' ||
      e.category === 'groceries' ||
      e.category === 'food'
    )
      continue;
    const key = labelKey(e.label);
    if (!key || known.includes(key)) continue;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const candidates: RecurringCandidate[] = [];
  for (const [key, lines] of groups) {
    const byMonth = new Map<string, ExpenseLine>();
    for (const line of lines) byMonth.set(monthOf(line.date), line);
    const months = [...byMonth.keys()].sort();
    if (months.length < 3) continue;
    const last = months[months.length - 1];
    if (months[months.length - 2] !== shiftMonth(last, -1)) continue;
    const amounts = [...byMonth.values()].map((l) => l.mainMinor);
    const ref = amounts[amounts.length - 1];
    if (!amounts.every((a) => Math.abs(a - ref) <= ref * 0.1)) continue;
    const latest = byMonth.get(last);
    if (!latest) continue;
    candidates.push({
      key,
      label: latest.label,
      amount: ref,
      dayOfMonth: Number(latest.date.slice(8, 10)),
      months: months.length,
    });
  }
  return candidates;
}

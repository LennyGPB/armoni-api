import { monthOf } from './periods.js';

export type SavingsProgress = {
  saved: number;
  target: number;
  ratio: number;
  left: number;
  /** Mois restants avant l'échéance (mois en cours compris), ou null sans échéance. */
  monthsLeft: number | null;
  /** Rythme nécessaire par mois pour tenir l'échéance (arrondi à l'euro supérieur). */
  perMonth: number | null;
};

function monthsBetween(fromMonth: string, toMonth: string): number {
  const [fy, fm] = fromMonth.split('-').map(Number);
  const [ty, tm] = toMonth.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm) + 1;
}

/** Progression d'un objectif d'épargne et rythme nécessaire (« 130 €/mois pour y arriver »). */
export function savingsProgress(
  saved: number,
  target: number,
  deadline: string | null,
  today: string,
): SavingsProgress {
  const left = Math.max(0, target - saved);
  const monthsLeft = deadline
    ? Math.max(1, monthsBetween(monthOf(today), monthOf(deadline)))
    : null;
  return {
    saved,
    target,
    ratio: target > 0 ? Math.min(1, saved / target) : 0,
    left,
    monthsLeft,
    perMonth:
      monthsLeft && left > 0 ? Math.ceil(left / monthsLeft / 100) * 100 : null,
  };
}

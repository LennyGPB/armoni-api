/** Module Budget : miroirs (client) des enums Prisma et constantes partagées. */

/** Ordre d'affichage des catégories (clés stables, libellés dans l'i18n). */
export const BUDGET_CATEGORIES = [
  'groceries',
  'food',
  'leisure',
  'transport',
  'housing',
  'subscriptions',
  'shopping',
  'health',
  'travel',
  'gifts',
  'other',
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const BUDGET_PERIODS = ['WEEK', 'MONTH'] as const;
export type BudgetPeriodKey = (typeof BUDGET_PERIODS)[number];

export const MAIN_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD'] as const;

/** Seuil de l'alerte douce (part de l'enveloppe). */
export const ENVELOPE_WARNING = 0.8;

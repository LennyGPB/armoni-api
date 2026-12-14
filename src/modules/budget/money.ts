/** Montants en unités mineures (centimes) : jamais de flottants pour additionner de l'argent. */

export function toMinor(amount: number): number {
  return Math.round(amount * 100);
}

export function fromMinor(minor: number): number {
  return minor / 100;
}

/** Conversion dans la devise principale (taux : 1 unité d'origine = `rate` unités principales). */
export function convertMinor(minor: number, rate: number): number {
  return Math.round(minor * rate);
}

/** Formatage localisé (« 12,50 € », « $12.50 »), sans décimales inutiles pour les montants ronds. */
export function formatMoney(
  minor: number,
  currency: string,
  locale: string,
): string {
  const amount = fromMinor(minor);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

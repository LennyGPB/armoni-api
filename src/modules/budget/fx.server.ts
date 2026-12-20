import { z } from 'zod';

import { dayToDbDate, type LocalDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';

/** Réponse de Frankfurter (taux de référence BCE, sans clé ; seules la date et les devises partent). */
const frankfurterSchema = z.object({ rates: z.record(z.string(), z.number()) });

/** Ordres de grandeur (1 EUR = …), seulement quand aucune source ne répond. */
const APPROXIMATE: Record<string, number> = {
  EUR: 1,
  USD: 1.15,
  GBP: 0.86,
  CHF: 0.94,
  CAD: 1.6,
  AUD: 1.75,
  JPY: 170,
  CNY: 8.2,
  SEK: 11,
  NOK: 11.6,
  DKK: 7.46,
  PLN: 4.25,
  CZK: 24.5,
  HUF: 395,
  RON: 5.05,
  TRY: 47,
  BRL: 6.2,
  MXN: 21.5,
  INR: 100,
  THB: 37.5,
  SGD: 1.49,
  HKD: 9,
  KRW: 1600,
  NZD: 1.95,
  ZAR: 20.3,
  ILS: 3.9,
  IDR: 19000,
  MYR: 4.9,
  PHP: 66,
};

/**
 * Taux du jour de la dépense (1 `from` = rate `to`), mis en cache en base.
 * Le week-end ou un jour férié, la source renvoie le dernier taux publié. En cas d'échec,
 * dernier taux connu pour cette paire, sinon 1 (la dépense garde son montant d'origine).
 */
export async function getRate(
  day: LocalDay,
  from: string,
  to: string,
): Promise<number> {
  if (from === to) return 1;
  const cached = await prisma.fxRate.findUnique({
    where: {
      date_base_quote: { date: dayToDbDate(day), base: from, quote: to },
    },
    select: { rate: true },
  });
  if (cached) return cached.rate;
  try {
    const response = await fetch(
      `https://api.frankfurter.app/${day}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (response.ok) {
      const parsed = frankfurterSchema.safeParse(await response.json());
      const rate = parsed.success ? parsed.data.rates[to] : undefined;
      if (rate && rate > 0) {
        await prisma.fxRate
          .upsert({
            where: {
              date_base_quote: {
                date: dayToDbDate(day),
                base: from,
                quote: to,
              },
            },
            create: { date: dayToDbDate(day), base: from, quote: to, rate },
            update: { rate },
          })
          .catch(() => undefined);
        return rate;
      }
    }
  } catch {
    // Hors ligne ou devise inconnue de la source : repli ci-dessous.
  }
  const latest = await prisma.fxRate.findFirst({
    where: { base: from, quote: to },
    orderBy: { date: 'desc' },
    select: { rate: true },
  });
  // Jamais 1 pour 1 entre deux monnaies : mieux vaut un ordre de grandeur juste.
  const base = APPROXIMATE[from];
  const quote = APPROXIMATE[to];
  return latest?.rate ?? (base && quote ? quote / base : 1);
}

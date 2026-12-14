import { z } from 'zod';

import { dayToDbDate, type LocalDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';

/** Réponse de Frankfurter (taux de référence BCE, sans clé ; seules la date et les devises partent). */
const frankfurterSchema = z.object({ rates: z.record(z.string(), z.number()) });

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
  return latest?.rate ?? 1;
}

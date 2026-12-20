import type { BriefContext, BriefSection } from '../types.js';

import { getCouple } from './service.js';

/** Faits Couple du brief : sortie du jour, date importante dans les 14 jours et idée de cadeau notée. */
export async function coupleBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const { partner, dates, planned, gifts } = await getCouple(
    ctx.userId,
    ctx.date,
  );
  const outing = planned.find((w) => w.inDays === 0);
  const next = dates[0]?.inDays <= 14 ? dates[0] : null;
  if (!outing && !next) return null;
  return {
    module: 'COUPLE',
    priority: next?.inDays === 0 ? 5 : outing ? 4 : 2,
    facts: {
      partnerName: partner,
      outingToday: outing?.text ?? null,
      importantDate: next?.title ?? null,
      importantDateInDays: next?.inDays ?? null,
      importantDateYears: next && next.years > 0 ? next.years : null,
      giftIdeaNoted: next ? (gifts[0]?.text ?? null) : null,
    },
  };
}

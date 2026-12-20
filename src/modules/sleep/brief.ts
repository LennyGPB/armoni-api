import type { BriefContext, BriefSection } from '../types.js';

import { getNights } from './service.js';
import { sleepTrends } from './rhythm.js';

const hours = (minutes: number) =>
  `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;

/** Faits Sommeil du brief : la nuit passée (si elle est notée) et ce qui aide à mieux dormir. */
export async function sleepBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const nights = await getNights(ctx.userId, ctx.date);
  const last = nights.find((n) => n.day === ctx.date);
  const trend = sleepTrends(nights)[0];
  if (!last && !trend) return null;
  const short = (last?.durationMin ?? 480) < 6 * 60;
  return {
    module: 'SLEEP',
    priority: last && (short || last.quality === 1) ? 3 : 1,
    facts: {
      sleptLastNight: last?.durationMin ? hours(last.durationMin) : null,
      nightWas: last?.quality
        ? (['bad', 'average', 'good'] as const)[last.quality - 1]
        : null,
      shortNight: last ? short : null,
      sleepTrendFactor: trend?.factor ?? null,
      sleepTrendEffect: trend ? `nights are ${trend.effect} with it` : null,
    },
  };
}

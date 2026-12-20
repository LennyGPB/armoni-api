import type { BriefContext, BriefSection } from '../types.js';

import { getDueCares } from './service.js';

const NAMES: Record<string, string> = {
  vaccine: 'vaccine',
  vet: 'vet appointment',
  deworm: 'deworming',
  flea: 'flea treatment',
  grooming: 'grooming',
  other: 'care',
};

/** Faits Animaux du brief : le soin du jour, celui en retard, ou le prochain (dans la semaine). */
export async function petsBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const cares = await getDueCares(ctx.userId, ctx.date, 7);
  if (cares.length === 0) return null;
  const today = cares.find((c) => c.inDays === 0);
  const late = cares.find((c) => c.inDays < 0);
  const soon = cares.find((c) => c.inDays > 0);
  const main = today ?? late ?? soon!;
  return {
    module: 'PETS',
    priority: today ? 4 : late ? 2 : 1,
    facts: {
      petName: main.pet,
      petCare: main.title ?? NAMES[main.kind] ?? NAMES.other,
      petCareToday: main.inDays === 0,
      petCareTime: main.inDays === 0 ? main.time : null,
      petCareInDays: main.inDays > 0 ? main.inDays : null,
      petCareLate: main.inDays < 0,
    },
  };
}

import { getUserClock } from '../../daily/clock.js';
import { shiftDay } from '../../daily/day.js';
import type { BriefContext, BriefSection } from '../types.js';

import { getMental, getMoods } from './service.js';

/** Faits Mental du brief : journée chargée, veille difficile, bon souvenir. Jamais de chiffre d'humeur. */
export async function mentalBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const yesterday = shiftDay(ctx.date, -1);
  const [mental, moods] = await Promise.all([
    getUserClock(ctx.userId).then((clock) =>
      getMental({ ...clock, today: ctx.date }),
    ),
    getMoods(ctx.userId, yesterday, yesterday),
  ]);
  const hard = (moods.get(yesterday) ?? 3) <= 2;
  if (!hard && !mental.busy && !mental.memory) return null;
  return {
    module: 'MENTAL',
    priority: hard ? 3 : mental.busy ? 2 : 0,
    facts: {
      yesterdayWasHard: hard,
      busyDay: mental.busy,
      breathingSuggested: (hard || mental.busy) && !mental.breathedToday,
      gratitudeMemory: mental.memory?.text ?? null,
    },
  };
}

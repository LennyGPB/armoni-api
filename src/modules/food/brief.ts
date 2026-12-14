import { getUserClock } from '../../daily/clock.js';

import type { BriefContext, BriefSection } from '../types.js';
import { getFoodOverview } from './service.js';

/** Faits Alimentation du brief : le repas de ce soir, ce qui manque pour le préparer, les courses. */
export async function foodBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const overview = await getFoodOverview(await getUserClock(ctx.userId));
  if (!overview.tonight && overview.toBuy === 0) return null;
  return {
    module: 'FOOD',
    priority: overview.tonight ? 2 : 1,
    facts: {
      tonightMeal:
        overview.tonight?.status === 'PLANNED'
          ? overview.tonight.recipe.title
          : null,
      tonightMinutes:
        overview.tonight?.status === 'PLANNED'
          ? overview.tonight.recipe.minutes
          : null,
      missingForTonight: overview.tonight?.missing.length
        ? overview.tonight.missing.slice(0, 5).join(', ')
        : null,
      missingCount: overview.tonight?.missing.length ?? 0,
      shoppingItemsLeft: overview.toBuy,
    },
  };
}

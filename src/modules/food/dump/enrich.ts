import type { ProposedAction } from '../../../dump/schemas.js';
import type { ModuleContext } from '../../types.js';

import { avoidedIn } from '../avoid.js';
import { getFoodSettings } from '../service.js';

/** Une recette inventée depuis une photo ne contient jamais un aliment à éviter : sinon, écartée. */
export async function enrichFoodActions(
  ctx: ModuleContext,
  actions: ProposedAction[],
): Promise<ProposedAction[]> {
  if (!actions.some((a) => a.tool === 'saveRecipe' && a.args.idea))
    return actions;
  const { avoid, dislikes } = await getFoodSettings(ctx.userId);
  return actions.filter(
    (a) =>
      a.tool !== 'saveRecipe' ||
      !a.args.idea ||
      avoidedIn(a.args, avoid, dislikes).length === 0,
  );
}

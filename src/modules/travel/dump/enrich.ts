import type { ProposedAction } from '../../../dump/schemas.js';
import { localTodayString } from '../../../dump/dates.js';

import type { ModuleContext } from '../../types.js';
import { matchTrip, tripOn } from '../service.js';

/**
 * À l'analyse d'un dump : une réservation est rangée dans son voyage (destination citée, sinon le
 * prochain voyage) ; un moment fort est rattaché au voyage en cours ce jour-là.
 */
export async function enrichTravelActions(
  ctx: ModuleContext,
  actions: ProposedAction[],
): Promise<ProposedAction[]> {
  if (
    !actions.some((a) => a.tool === 'addBooking' || a.tool === 'addTripMoment')
  )
    return actions;
  const today = localTodayString(new Date(), ctx.timeZone);
  const result: ProposedAction[] = [];
  for (const action of actions) {
    if (action.tool === 'addBooking') {
      const trip = await matchTrip(ctx.userId, action.args.destination, today);
      result.push(
        trip
          ? { ...action, args: { ...action.args, tripId: trip.id } }
          : action,
      );
    } else if (action.tool === 'addTripMoment') {
      const trip = await tripOn(ctx.userId, action.args.date);
      result.push(
        trip
          ? { ...action, args: { ...action.args, tripId: trip.id } }
          : action,
      );
    } else result.push(action);
  }
  return result;
}

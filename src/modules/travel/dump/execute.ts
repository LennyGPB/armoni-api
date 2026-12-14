import type { ProposedAction } from '../../../dump/schemas.js';
import { dayToDbDate } from '../../../daily/day.js';

import type { ModuleDumpTools } from '../../types.js';

type Action<T extends ProposedAction['tool']> = Extract<
  ProposedAction,
  { tool: T }
>;

/** Outils du dump du module Voyage. */
export const travelDumpTools: ModuleDumpTools = {
  saveTripIdea: {
    execute: async (tx, ctx, action: Action<'saveTripIdea'>) => {
      const { destination, period, notes } = action.args;
      await tx.trip.create({
        data: {
          userId: ctx.userId,
          title: destination,
          destination,
          status: 'IDEA',
          period,
          notes,
        },
      });
    },
  },
  addBooking: {
    execute: async (tx, ctx, action: Action<'addBooking'>) => {
      const a = action.args;
      let tripId = a.tripId;
      if (tripId)
        tripId =
          (
            await tx.trip.findFirst({
              where: { id: tripId, userId: ctx.userId },
              select: { id: true },
            })
          )?.id ?? null;
      // Aucun voyage correspondant : on en crée un, à compléter (dates, budget).
      if (!tripId) {
        const destination = a.destination ?? a.title;
        tripId = (
          await tx.trip.create({
            data: {
              userId: ctx.userId,
              title: destination,
              destination,
              status: a.date ? 'PLANNED' : 'IDEA',
              startDate: a.date ? dayToDbDate(a.date) : null,
              endDate: a.date ? dayToDbDate(a.date) : null,
            },
            select: { id: true },
          })
        ).id;
      }
      await tx.tripBooking.create({
        data: {
          tripId,
          kind: a.kind,
          title: a.title,
          date: a.date ? dayToDbDate(a.date) : null,
          time: a.time,
          reference: a.reference,
        },
      });
    },
  },
  addTripMoment: {
    execute: async (tx, ctx, action: Action<'addTripMoment'>) => {
      const { tripId, text, date } = action.args;
      if (!tripId) return;
      const trip = await tx.trip.findFirst({
        where: { id: tripId, userId: ctx.userId },
        select: { id: true },
      });
      if (trip)
        await tx.tripMoment.create({
          data: { tripId: trip.id, date: dayToDbDate(date), text },
        });
    },
  },
};

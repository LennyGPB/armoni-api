import type { ProposedAction } from '../../../dump/schemas.js';

import type { ModuleDumpTools } from '../../types.js';
import { checkHabitOn, createHabitRecord } from '../service.js';

type Action<T extends ProposedAction['tool']> = Extract<
  ProposedAction,
  { tool: T }
>;

/** Outils du dump du module Routines : exécutés dans la transaction de validation. */
export const routinesDumpTools: ModuleDumpTools = {
  checkHabit: {
    execute: async (tx, ctx, action: Action<'checkHabit'>) => {
      const { habitId, habit, date, create } = action.args;
      let id = habitId;
      // Habitude inconnue : créée (tous les jours) puis cochée.
      if (!id && create) {
        id = (
          await createHabitRecord(
            ctx.userId,
            {
              name: habit.slice(0, 80),
              frequency: 'DAILY',
              timesPerWeek: null,
              weekdays: [],
              moment: null,
              targetMinutes: null,
              aspiration: null,
            },
            tx,
          )
        ).id;
      }
      if (id) await checkHabitOn(ctx.userId, id, date, 'DUMP', tx);
    },
  },
  createHabit: {
    execute: async (tx, ctx, action: Action<'createHabit'>) => {
      const { name, frequency, timesPerWeek, weekdays, moment, minutes } =
        action.args;
      await createHabitRecord(
        ctx.userId,
        {
          name,
          frequency,
          timesPerWeek,
          weekdays,
          moment,
          targetMinutes: minutes,
          aspiration: null,
        },
        tx,
      );
    },
  },
};

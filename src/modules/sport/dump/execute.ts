import type { ProposedAction } from '../../../dump/schemas.js';

import type { ModuleDumpTools } from '../../types.js';
import { getSportSettings, saveWorkout } from '../service.js';
import { exerciseKey } from '../types.js';

type Action<T extends ProposedAction['tool']> = Extract<
  ProposedAction,
  { tool: T }
>;

/** Outils du dump du module Sport : exécutés dans la transaction de validation. */
export const sportDumpTools: ModuleDumpTools = {
  logWorkout: {
    execute: async (tx, ctx, action: Action<'logWorkout'>) => {
      const a = action.args;
      const name = a.exercise ?? a.activity;
      // « 3 séries de 10 tractions » : une ligne par série.
      const sets =
        a.sets && (a.reps || a.weightKg)
          ? Array.from({ length: a.sets }, () => ({
              exerciseKey: exerciseKey(name),
              exerciseName: name,
              reps: a.reps,
              weightKg: a.weightKg,
              durationSec: null,
            }))
          : [];
      await saveWorkout(
        ctx.userId,
        {
          date: a.date,
          title: a.activity,
          planSessionId: a.planSessionId,
          durationMin: a.durationMin,
          distanceKm: a.distanceKm,
          light: false,
          notes: a.details,
          source: 'DUMP',
          sets,
        },
        tx,
      );
    },
  },
  updateSportProfile: {
    execute: async (tx, ctx, action: Action<'updateSportProfile'>) => {
      const { goal, equipment, sessionsPerWeek } = action.args;
      const current = await getSportSettings(ctx.userId, tx);
      const settings = {
        ...current,
        ...(goal
          ? { goal: [goal, ...current.goal.filter((g) => g !== goal)] }
          : {}),
        ...(equipment ? { equipment } : {}),
        ...(sessionsPerWeek ? { sessionsPerWeek } : {}),
      };
      await tx.userModule.upsert({
        where: { userId_key: { userId: ctx.userId, key: 'SPORT' } },
        create: { userId: ctx.userId, key: 'SPORT', enabled: true, settings },
        update: { settings },
      });
    },
  },
};

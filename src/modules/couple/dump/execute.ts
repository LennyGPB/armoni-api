import { dayToDbDate } from '../../../daily/day.js';
import type { ModuleDumpTools } from '../../types.js';

export const coupleDumpTools: ModuleDumpTools = {
  saveCoupleWish: {
    execute: async (tx, ctx, action) => {
      const { plannedOn, ...wish } = action.args;
      await tx.coupleWish.create({
        data: {
          userId: ctx.userId,
          ...wish,
          plannedOn:
            plannedOn && wish.kind === 'outing' ? dayToDbDate(plannedOn) : null,
        },
      });
    },
  },
  addImportantDate: {
    execute: async (tx, ctx, action) => {
      await tx.importantDate.create({
        data: {
          userId: ctx.userId,
          ...action.args,
          date: dayToDbDate(action.args.date),
        },
      });
    },
  },
};

import { dayToDbDate, localDay } from '../../../daily/day.js';
import type { ModuleDumpTools } from '../../types.js';

export const mentalDumpTools: ModuleDumpTools = {
  logMood: {
    execute: async (tx, ctx, action) => {
      const date = dayToDbDate(localDay(ctx.now, ctx.timeZone));
      await tx.moodLog.upsert({
        where: { userId_date: { userId: ctx.userId, date } },
        create: { userId: ctx.userId, date, ...action.args },
        update: action.args,
      });
    },
  },
  addGratitude: {
    execute: async (tx, ctx, action) => {
      await tx.gratitude.create({
        data: {
          userId: ctx.userId,
          date: dayToDbDate(localDay(ctx.now, ctx.timeZone)),
          text: action.args.text,
        },
      });
    },
  },
};

import { dayToDbDate, localDay } from '../../../daily/day.js';
import type { ModuleDumpTools } from '../../types.js';

import { alignDailyTimes } from '../service.js';

export const sleepDumpTools: ModuleDumpTools = {
  logSleep: {
    execute: async (tx, ctx, action) => {
      const { date: day, factors, ...said } = action.args;
      const date = dayToDbDate(day);
      // Nuit déjà notée : on complète (« mal dormi » n'efface pas les heures).
      const known = Object.fromEntries(
        Object.entries(said).filter(([, value]) => value !== null),
      );
      await tx.sleepLog.upsert({
        where: { userId_date: { userId: ctx.userId, date } },
        create: { userId: ctx.userId, date, factors, ...said },
        update: { ...known, ...(factors.length > 0 ? { factors } : {}) },
      });
    },
    // Le brief et le check-in suivent le rythme réel.
    after: (ctx) =>
      alignDailyTimes(ctx.userId, localDay(new Date(), ctx.timeZone)),
  },
};

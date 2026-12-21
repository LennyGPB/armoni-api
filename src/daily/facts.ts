import { z } from 'zod';

import { prisma } from '../prisma/client.js';
import { MODULE_SERVER } from '../modules/registry.server.js';
import { progressBriefFacts } from '../progress/brief.js';

import type { UserClock } from './clock.js';
import { dayToDbDate, localInstant, shiftDay, type LocalDay } from './day.js';
import type { BriefFacts } from './facts-schema.js';
import { getDayTasks, getOverdueTasks } from './tasks.server.js';
import { openModules } from '../premium/access.js';

const answersSchema = z
  .object({ postponed: z.array(z.string()).optional() })
  .catch({});

/**
 * Faits du brief d'un jour local, sans IA : tâches du jour (par heure), tâches en retard (3 max),
 * check-in de la veille, et la section de chaque module actif.
 */
export async function collectBriefFacts(
  clock: UserClock,
  day: LocalDay,
): Promise<BriefFacts> {
  const { userId, timeZone, locale } = clock;
  const [tasks, overdue, yesterday, modules, progress] = await Promise.all([
    getDayTasks(userId, day, timeZone),
    getOverdueTasks(userId, day, timeZone, 3),
    prisma.checkin.findUnique({
      where: { userId_date: { userId, date: dayToDbDate(shiftDay(day, -1)) } },
      select: { mood: true, energy: true, answers: true },
    }),
    openModules(
      userId,
      prisma.userModule.findMany({
        where: { userId, enabled: true },
        select: { key: true },
      }),
    ),
    // Une progression en échec ne doit pas priver l'utilisateur de son brief.
    progressBriefFacts(userId).catch(() => null),
  ]);

  const sections = await Promise.all(
    modules.map(async ({ key }) => {
      const definition = MODULE_SERVER[key];
      if (!definition?.briefSection) return null;
      // Une section en échec ne doit pas priver l'utilisateur de son brief.
      return definition
        .briefSection({ userId, locale, timeZone, date: day })
        .catch(() => null);
    }),
  );

  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    timeZone,
  }).format(localInstant(day, '12:00', timeZone));

  return {
    date: day,
    weekday,
    firstName: clock.firstName,
    tasks: tasks
      .filter((task) => task.status !== 'SKIPPED')
      .map((task) => ({
        id: task.id,
        title: task.title,
        time: task.time,
        done: task.status === 'DONE',
        module: task.module,
      })),
    overdue: overdue.map((task) => ({
      id: task.id,
      title: task.title,
      day: task.day,
    })),
    yesterday: yesterday
      ? {
          mood: yesterday.mood,
          energy: yesterday.energy,
          postponedTasks:
            answersSchema.parse(yesterday.answers).postponed?.length ?? 0,
        }
      : null,
    modules: sections
      .filter((section) => section !== null)
      .sort((a, b) => b.priority - a.priority),
    // Progression (XP, quêtes) : phase 7.
    progress,
  };
}

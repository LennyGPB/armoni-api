import { z } from 'zod';

import { prisma } from '../prisma/client.js';

import { getUserClock } from './clock.js';
import { dayBounds, localDay, localTime, type LocalDay } from './day.js';
import { postponedDate, sortDayTasks, type DayTask } from './tasks.js';

const taskDataSchema = z.object({ time: z.string().nullish() }).catch({});

function toDayTask(
  item: {
    id: string;
    title: string;
    module: string | null;
    taskStatus: DayTask['status'] | null;
    data: unknown;
    date: Date | null;
  },
  timeZone: string,
): DayTask {
  const declared = taskDataSchema.parse(item.data).time ?? null;
  return {
    id: item.id,
    title: item.title,
    // Heure déclarée au dump ; sinon, celle de la date si elle n'est pas minuit.
    time:
      declared ??
      (item.date && localTime(item.date, timeZone) !== '00:00'
        ? localTime(item.date, timeZone)
        : null),
    module: item.module,
    status: item.taskStatus ?? 'TODO',
  };
}

const select = {
  id: true,
  title: true,
  module: true,
  taskStatus: true,
  data: true,
  date: true,
} as const;

/** Tâches datées du jour local (toutes, faites comprises), triées par heure. */
export async function getDayTasks(
  userId: string,
  day: LocalDay,
  timeZone: string,
): Promise<DayTask[]> {
  const { start, end } = dayBounds(day, timeZone);
  const items = await prisma.item.findMany({
    where: { userId, type: 'TASK', date: { gte: start, lt: end } },
    select,
  });
  return sortDayTasks(items.map((item) => toDayTask(item, timeZone)));
}

/** Tâches en retard (à faire, datées avant aujourd'hui), les plus récentes d'abord. */
export async function getOverdueTasks(
  userId: string,
  day: LocalDay,
  timeZone: string,
  limit = 3,
): Promise<(DayTask & { day: LocalDay })[]> {
  const { start } = dayBounds(day, timeZone);
  const items = await prisma.item.findMany({
    where: { userId, type: 'TASK', taskStatus: 'TODO', date: { lt: start } },
    orderBy: { date: 'desc' },
    take: limit,
    select,
  });
  return items.map((item) => ({
    ...toDayTask(item, timeZone),
    day: item.date ? localDay(item.date, timeZone) : day,
  }));
}

/** Report d'une tâche de l'utilisateur (aussi utilisé par le check-in). */
/** (Serveur uniquement : jamais exposé comme action, l'appelant vérifie la session.) */
export async function postponeOwnedTask(
  userId: string,
  id: string,
): Promise<boolean> {
  const [clock, task] = await Promise.all([
    getUserClock(userId),
    prisma.item.findFirst({
      where: { id, userId, type: 'TASK' },
      select: { data: true },
    }),
  ]);
  if (!task) return false;
  const time = taskDataSchema.parse(task.data).time ?? null;
  await prisma.item.update({
    where: { id },
    data: {
      date: postponedDate(time, clock.today, clock.timeZone),
      taskStatus: 'TODO',
    },
  });
  return true;
}

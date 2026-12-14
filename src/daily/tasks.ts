import { localInstant, shiftDay, type LocalDay } from './day.js';

/** Tâche telle qu'affichée dans le programme du jour et le check-in. */
export type DayTask = {
  id: string;
  title: string;
  /** Heure locale `HH:mm`, ou null si la tâche n'a pas d'heure. */
  time: string | null;
  module: string | null;
  status: 'TODO' | 'DONE' | 'SKIPPED';
};

/**
 * « Reporter à demain » : la tâche passe au lendemain d'AUJOURD'HUI (même une tâche en retard),
 * à la même heure locale si elle en avait une, sinon en début de journée.
 */
export function postponedDate(
  time: string | null,
  today: LocalDay,
  timeZone: string,
): Date {
  return localInstant(shiftDay(today, 1), time ?? '00:00', timeZone);
}

/** Programme du jour : tâches avec heure d'abord (par heure), puis celles sans heure (par titre). */
export function sortDayTasks<T extends { time: string | null; title: string }>(
  tasks: T[],
): T[] {
  return [...tasks].sort((a, b) => {
    if (a.time && b.time) return a.time.localeCompare(b.time);
    if (a.time) return -1;
    if (b.time) return 1;
    return a.title.localeCompare(b.title);
  });
}

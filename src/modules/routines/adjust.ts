import { shiftDay, type LocalDay } from '../../daily/day.js';

import { regularity, type HabitHistory } from './streak.js';

/** Fenêtre d'observation et délai avant de reproposer une suggestion ignorée. */
export const ADJUST_WINDOW_DAYS = 21;
/** En dessous de cette régularité sur 3 semaines, on propose d'alléger. */
export const ADJUST_THRESHOLD = 0.4;

export type Adjustment =
  | { kind: 'frequency'; timesPerWeek: number }
  | { kind: 'duration'; minutes: number }
  | { kind: 'pause' };

/**
 * Habitude très peu tenue depuis 3 semaines → une proposition d'allègement, bienveillante :
 * moins souvent, plus court, ou une pause. Une suggestion ignorée ne revient pas avant 3 semaines.
 */
export function suggestAdjustment(
  history: HabitHistory & { targetMinutes: number | null },
  today: LocalDay,
  dismissedDay: LocalDay | null,
): Adjustment | null {
  if (history.startDay > shiftDay(today, -ADJUST_WINDOW_DAYS)) return null;
  if (dismissedDay && dismissedDay > shiftDay(today, -ADJUST_WINDOW_DAYS))
    return null;
  if (regularity(history, today, ADJUST_WINDOW_DAYS) >= ADJUST_THRESHOLD)
    return null;

  const perWeek =
    history.frequency === 'DAILY'
      ? 7
      : history.frequency === 'WEEKDAYS'
        ? history.weekdays.length
        : Math.max(1, history.timesPerWeek ?? 1);
  if (perWeek > 3) return { kind: 'frequency', timesPerWeek: 3 };
  if (history.targetMinutes && history.targetMinutes > 5)
    return {
      kind: 'duration',
      minutes: Math.max(5, Math.round(history.targetMinutes / 2 / 5) * 5),
    };
  if (perWeek > 1) return { kind: 'frequency', timesPerWeek: perWeek - 1 };
  return { kind: 'pause' };
}

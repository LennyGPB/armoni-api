import { shiftDay, type LocalDay } from '../../daily/day.js';

import { JOKERS_PER_MONTH, type HabitFrequencyKey } from './types.js';

/**
 * Séries et jokers d'une habitude (logique pure, testée).
 * - Quotidienne / jours précis : la série se compte en jours prévus réussis.
 * - X fois par semaine : la série se compte en semaines réussies (lundi → dimanche).
 * - La journée (ou la semaine) en cours ne casse jamais la série tant qu'elle n'est pas finie.
 * - Jokers : 2 par mois civil et par habitude ; un raté en consomme un automatiquement
 *   (dans l'ordre chronologique), et la série continue (le joker ne compte pas dans sa longueur).
 * - Les jours en pause ne comptent pas.
 */

export type Schedule = {
  frequency: HabitFrequencyKey;
  timesPerWeek: number | null;
  /** 1 = lundi … 7 = dimanche. */
  weekdays: number[];
};

export type Pause = {
  from: LocalDay;
  to: LocalDay | null;
  /** Pause d'un voyage : elle suit ses dates. */
  trip?: string;
};

export type HabitHistory = Schedule & {
  /** Premier jour suivi (création). */
  startDay: LocalDay;
  pauses: Pause[];
  checks: ReadonlySet<LocalDay>;
};

export type DayStatus = 'done' | 'joker' | 'missed' | 'off' | 'pending';

export type StreakInfo = {
  current: number;
  best: number;
  unit: 'days' | 'weeks';
  /** Jokers restants ce mois-ci. */
  jokersLeft: number;
  /** La série se joue aujourd'hui (prévue, pas encore faite, série > 0, plus de joker). */
  atRisk: boolean;
};

/** Jour de la semaine ISO (1 = lundi … 7 = dimanche). */
export function isoWeekday(day: LocalDay): number {
  const [y, m, d] = day.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** Lundi de la semaine du jour. */
export function weekStart(day: LocalDay): LocalDay {
  return shiftDay(day, 1 - isoWeekday(day));
}

const monthOf = (day: LocalDay) => day.slice(0, 7);

export function isPaused(day: LocalDay, pauses: Pause[]): boolean {
  return pauses.some(
    (pause) => day >= pause.from && (pause.to === null || day <= pause.to),
  );
}

/** Habitude prévue ce jour-là (hors « X fois par semaine », qui n'a pas de jour fixe). */
export function isScheduledOn(schedule: Schedule, day: LocalDay): boolean {
  if (schedule.frequency === 'DAILY') return true;
  if (schedule.frequency === 'WEEKDAYS')
    return schedule.weekdays.includes(isoWeekday(day));
  return true;
}

function daysBetween(from: LocalDay, to: LocalDay): LocalDay[] {
  const days: LocalDay[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.push(day);
  return days;
}

/** Statut de chaque jour, du premier jour suivi à aujourd'hui (jours prévus : done / joker / missed). */
export function dayStatuses(
  history: HabitHistory,
  today: LocalDay,
): Map<LocalDay, DayStatus> {
  const statuses = new Map<LocalDay, DayStatus>();
  if (history.startDay > today) return statuses;

  // « X fois par semaine » : pas de jour prévu ; un jour est fait ou neutre (la réussite se juge à la semaine).
  if (history.frequency === 'WEEKLY') {
    for (const day of daysBetween(history.startDay, today))
      statuses.set(day, history.checks.has(day) ? 'done' : 'off');
    return statuses;
  }

  const jokersUsed = new Map<string, number>();
  for (const day of daysBetween(history.startDay, today)) {
    if (isPaused(day, history.pauses) || !isScheduledOn(history, day)) {
      statuses.set(day, history.checks.has(day) ? 'done' : 'off');
      continue;
    }
    if (history.checks.has(day)) {
      statuses.set(day, 'done');
    } else if (day === today) {
      statuses.set(day, 'pending');
    } else {
      const used = jokersUsed.get(monthOf(day)) ?? 0;
      if (used < JOKERS_PER_MONTH) {
        jokersUsed.set(monthOf(day), used + 1);
        statuses.set(day, 'joker');
      } else {
        statuses.set(day, 'missed');
      }
    }
  }
  return statuses;
}

type WeekStatus = { start: LocalDay; status: DayStatus; count: number };

/** Semaines (lundi → dimanche) d'une habitude « X fois par semaine ». */
export function weekStatuses(
  history: HabitHistory,
  today: LocalDay,
): WeekStatus[] {
  const target = Math.max(1, history.timesPerWeek ?? 1);
  const weeks: WeekStatus[] = [];
  const jokersUsed = new Map<string, number>();
  const currentWeek = weekStart(today);
  for (
    let start = weekStart(history.startDay);
    start <= currentWeek;
    start = shiftDay(start, 7)
  ) {
    const days = daysBetween(start, shiftDay(start, 6));
    const count = days.filter((day) => history.checks.has(day)).length;
    const activeDays = days.filter(
      (day) => day >= history.startDay && !isPaused(day, history.pauses),
    );
    let status: DayStatus;
    if (count >= target) status = 'done';
    else if (start === currentWeek) status = 'pending';
    // Semaine entièrement en pause, ou commencée trop tard pour être tenue : neutre.
    else if (activeDays.length < target) status = 'off';
    else {
      const month = monthOf(shiftDay(start, 6));
      const used = jokersUsed.get(month) ?? 0;
      if (used < JOKERS_PER_MONTH) {
        jokersUsed.set(month, used + 1);
        status = 'joker';
      } else status = 'missed';
    }
    weeks.push({ start, status, count });
  }
  return weeks;
}

/** Série en cours, meilleure série, jokers restants ce mois-ci. */
export function streakInfo(history: HabitHistory, today: LocalDay): StreakInfo {
  const weekly = history.frequency === 'WEEKLY';
  const sequence: DayStatus[] = weekly
    ? weekStatuses(history, today).map((week) => week.status)
    : [...dayStatuses(history, today)].map(([, status]) => status);

  let best = 0;
  let run = 0;
  for (const status of sequence) {
    if (status === 'done') run += 1;
    else if (status === 'missed') run = 0;
    best = Math.max(best, run);
  }

  let current = 0;
  for (let i = sequence.length - 1; i >= 0; i -= 1) {
    const status = sequence[i];
    if (status === 'done') current += 1;
    else if (status === 'missed') break;
  }

  const month = monthOf(today);
  let used = 0;
  if (weekly) {
    used = weekStatuses(history, today).filter(
      (week) =>
        week.status === 'joker' && monthOf(shiftDay(week.start, 6)) === month,
    ).length;
  } else {
    for (const [day, status] of dayStatuses(history, today))
      if (status === 'joker' && monthOf(day) === month) used += 1;
  }
  const jokersLeft = Math.max(0, JOKERS_PER_MONTH - used);

  const todayStatus = weekly
    ? sequence.at(-1)
    : dayStatuses(history, today).get(today);
  const atRisk =
    todayStatus === 'pending' && current > 0 && jokersLeft === 0 && !weekly;

  return { current, best, unit: weekly ? 'weeks' : 'days', jokersLeft, atRisk };
}

/** Prévue aujourd'hui ? (« X fois par semaine » : tant que l'objectif de la semaine n'est pas atteint.) */
export function isDueToday(history: HabitHistory, today: LocalDay): boolean {
  if (isPaused(today, history.pauses) || history.startDay > today) return false;
  if (history.frequency !== 'WEEKLY') return isScheduledOn(history, today);
  if (history.checks.has(today)) return true;
  const start = weekStart(today);
  const count = daysBetween(start, today).filter((day) =>
    history.checks.has(day),
  ).length;
  return count < Math.max(1, history.timesPerWeek ?? 1);
}

/** Régularité sur les `days` derniers jours (0 à 1), aujourd'hui exclu. */
export function regularity(
  history: HabitHistory,
  today: LocalDay,
  days = 30,
): number {
  const from = shiftDay(today, -days);
  const yesterday = shiftDay(today, -1);
  if (history.frequency === 'WEEKLY') {
    const active = daysBetween(
      from > history.startDay ? from : history.startDay,
      yesterday,
    ).filter((day) => !isPaused(day, history.pauses));
    if (active.length === 0) return 1;
    const done = active.filter((day) => history.checks.has(day)).length;
    const expected =
      (active.length / 7) * Math.max(1, history.timesPerWeek ?? 1);
    return Math.min(1, done / expected);
  }
  let scheduled = 0;
  let done = 0;
  for (const [day, status] of dayStatuses(history, yesterday)) {
    if (day < from) continue;
    if (status === 'off' || status === 'pending') continue;
    scheduled += 1;
    if (status === 'done') done += 1;
  }
  return scheduled === 0 ? 1 : done / scheduled;
}

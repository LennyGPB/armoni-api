import { shiftDay, type LocalDay } from '../../daily/day.js';
import { isoWeekday, weekStart } from '../routines/streak.js';

import type { PlanSession } from './types.js';

/** Séance faite (vue minimale pour la semaine). */
export type DoneWorkout = {
  date: LocalDay;
  planSessionId: string | null;
  kind: 'PLANNED' | 'FREE';
};

export type WeekDayStatus =
  /** Séance du programme faite. */
  | 'done'
  /** Sport hors programme fait (sans séance prévue ce jour-là). */
  | 'free'
  /** Séance prévue aujourd'hui, pas encore faite. */
  | 'today'
  /** Séance prévue plus tard dans la semaine. */
  | 'upcoming'
  /** Séance ratée qui n'a pas pu être rattrapée cette semaine. */
  | 'missed'
  /** Pas de séance. */
  | 'rest';

export type WeekDay = {
  day: LocalDay;
  status: WeekDayStatus;
  /** Séance prévue (ou rattrapée) ce jour-là. */
  session: PlanSession | null;
  /** La séance vient d'un autre jour (ratée, décalée ici). */
  moved: boolean;
};

export type WeekView = {
  days: WeekDay[];
  /** Séance à faire aujourd'hui (prévue, ou rattrapage d'une séance ratée). */
  today: { session: PlanSession; moved: boolean } | null;
  done: number;
  planned: number;
};

/** Séance du programme faite ce jour-là, même un rattrapage ou choisie librement. */
export function sessionDoneOn(
  sessions: PlanSession[],
  workouts: DoneWorkout[],
  day: LocalDay,
): PlanSession | null {
  const ids = new Set(
    workouts.filter((w) => w.date === day).map((w) => w.planSessionId),
  );
  return sessions.find((s) => ids.has(s.id)) ?? null;
}

/**
 * La semaine en cours (lundi → dimanche), sans culpabiliser : une séance ratée est décalée au
 * prochain jour libre de la semaine (aujourd'hui compris) ; s'il n'y en a plus, elle est marquée
 * ratée. Une séance faite un autre jour que prévu compte quand même.
 */
export function buildWeek(
  sessions: PlanSession[],
  workouts: DoneWorkout[],
  today: LocalDay,
  /** Premier jour du programme : avant, rien n'était prévu (ni raté, ni à rattraper). */
  planStart: LocalDay | null = null,
): WeekView {
  const start = weekStart(today);
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(start, i));
  const inWeek = workouts.filter((w) => w.date >= start && w.date <= days[6]);
  const doneIds = new Set(
    inWeek.flatMap((w) => (w.planSessionId ? [w.planSessionId] : [])),
  );
  const byDay = new Map(sessions.map((s) => [s.day, s]));

  const result: WeekDay[] = days.map((day) => ({
    day,
    status: 'rest',
    session: null,
    moved: false,
  }));
  const backlog: PlanSession[] = [];

  // Prévue ce jour-là : le programme avait commencé, et la séance y était déjà.
  const wasPlanned = (session: PlanSession, day: LocalDay) =>
    (!planStart || day >= planStart) &&
    (!session.since || day >= session.since);

  days.forEach((day, index) => {
    const slot = byDay.get(isoWeekday(day));
    const planned = slot && wasPlanned(slot, day) ? slot : null;
    const entry = result[index];
    if (planned && doneIds.has(planned.id)) {
      entry.session = planned;
      entry.status = 'done';
      return;
    }
    if (day < today) {
      if (planned) backlog.push(planned);
      if (inWeek.some((w) => w.date === day)) entry.status = 'free';
      return;
    }
    // Aujourd'hui ou plus tard : la séance prévue, sinon un rattrapage.
    if (planned) {
      entry.session = planned;
      entry.status = day === today ? 'today' : 'upcoming';
      return;
    }
    const caught = backlog.shift();
    if (caught) {
      entry.session = caught;
      entry.moved = true;
      entry.status = day === today ? 'today' : 'upcoming';
    } else if (inWeek.some((w) => w.date === day)) entry.status = 'free';
  });

  // Séances qui n'ont plus de place cette semaine : marquées ratées, à leur jour d'origine.
  for (const missed of backlog) {
    const index = result.findIndex((d) => isoWeekday(d.day) === missed.day);
    if (index !== -1 && result[index].status !== 'free') {
      result[index].status = 'missed';
      result[index].session = missed;
    }
  }

  const todayEntry = result.find((d) => d.day === today);
  // Semaine du lancement : seules les séances à partir du premier jour (ou de leur ajout) comptent.
  const planned = sessions.filter((s) =>
    wasPlanned(s, shiftDay(start, s.day - 1)),
  ).length;
  // Séances libres (sport hors programme) : comptent dans la semaine, sans dépasser le prévu.
  const free = inWeek.filter((w) => w.kind === 'FREE').length;
  return {
    days: result,
    today:
      todayEntry?.session && todayEntry.status === 'today'
        ? { session: todayEntry.session, moved: todayEntry.moved }
        : null,
    done: Math.min(Math.max(planned, free), doneIds.size + free),
    planned,
  };
}

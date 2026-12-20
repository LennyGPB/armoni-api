import type { Prisma } from '../../generated/prisma/client.js';
import type { UserClock } from '../../daily/clock.js';
import { defaultTimeZone, isTimeZone } from '../../common/locale.js';
import {
  dayToDbDate,
  dbDateToDay,
  localDay,
  shiftDay,
  type LocalDay,
} from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import { checkHabitOn, uncheckHabitOn } from '../routines/service.js';
import { weekStart } from '../routines/streak.js';

import { isSportHabit } from './match.js';
import {
  lighten,
  nextTargets,
  shorten,
  type LastPerformance,
} from './progression.js';
import {
  bestsByExercise,
  newRecords,
  type PersonalRecord,
  type SetRecord,
} from './records.js';
import {
  planSessionsSchema,
  readSportSettings,
  type Exercise,
  type PlanSession,
  type SportSettings,
} from './types.js';
import { buildWeek, sessionDoneOn, type WeekView } from './week.js';

type Db = Prisma.TransactionClient | typeof prisma;

export async function getSportSettings(
  userId: string,
  db: Db = prisma,
): Promise<SportSettings> {
  const row = await db.userModule.findUnique({
    where: { userId_key: { userId, key: 'SPORT' } },
    select: { settings: true },
  });
  return readSportSettings(row?.settings);
}

export type ActivePlan = {
  id: string;
  sessions: PlanSession[];
  note: string | null;
  instruction: string | null;
  createdAt: Date;
};

export async function getActivePlan(
  userId: string,
  db: Db = prisma,
): Promise<ActivePlan | null> {
  const plan = await db.workoutPlan.findFirst({
    where: { userId, active: true },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      sessions: true,
      note: true,
      instruction: true,
      createdAt: true,
    },
  });
  if (!plan) return null;
  const sessions = planSessionsSchema.safeParse(plan.sessions);
  return sessions.success ? { ...plan, sessions: sessions.data } : null;
}

/** Dernière performance de chaque exercice (séries de la dernière séance où il apparaît). */
async function lastPerformances(
  userId: string,
  keys: string[],
): Promise<Map<string, LastPerformance>> {
  if (keys.length === 0) return new Map();
  const sets = await prisma.workoutSet.findMany({
    where: { exerciseKey: { in: keys }, workout: { userId } },
    orderBy: { workout: { date: 'desc' } },
    take: 400,
    select: {
      exerciseKey: true,
      reps: true,
      weightKg: true,
      durationSec: true,
      workoutId: true,
    },
  });
  const result = new Map<string, LastPerformance & { workoutId: string }>();
  for (const set of sets) {
    const current = result.get(set.exerciseKey);
    if (!current)
      result.set(set.exerciseKey, { workoutId: set.workoutId, sets: [set] });
    else if (current.workoutId === set.workoutId) current.sets.push(set);
  }
  return result;
}

/** « Séance plus courte » acceptée aujourd'hui (proposition de l'accueil après une mauvaise nuit). */
async function acceptedShorter(
  userId: string,
  today: LocalDay,
): Promise<boolean> {
  const answer = await prisma.linkAnswer.findUnique({
    where: { userId_kind_key: { userId, kind: 'SLEEP', key: today } },
    select: { accepted: true },
  });
  return answer?.accepted ?? false;
}

const shorterToday = (week: WeekView): WeekView =>
  week.today
    ? {
        ...week,
        today: { ...week.today, session: shorten(week.today.session) },
      }
    : week;

/** Séance du jour prête à faire : objectifs progressifs, allégée si l'énergie était basse hier. */
export type TodaySession = PlanSession & {
  moved: boolean;
  light: boolean;
  /** Pourquoi elle est allégée : énergie basse hier, ou mauvaise nuit (proposition acceptée). */
  lightFor: 'energy' | 'sleep' | null;
};

export type SportOverview = {
  settings: SportSettings;
  plan: ActivePlan | null;
  week: WeekView;
  today: TodaySession | null;
  /** Séance du jour déjà faite (vue « bravo »). */
  todayDone: boolean;
  /** Séance du programme faite aujourd'hui (aussi un rattrapage). */
  doneToday: PlanSession | null;
  records: (PersonalRecord & { date: LocalDay })[];
  progress: {
    key: string;
    name: string;
    unit: 'kg' | 'reps' | 's' | 'km';
    points: { day: LocalDay; value: number }[];
  }[];
  history: {
    id: string;
    date: LocalDay;
    title: string;
    durationMin: number | null;
    distanceKm: number | null;
    sets: number;
    kind: 'PLANNED' | 'FREE';
  }[];
};

/** Vue complète du module pour un jour local. */
export async function getSportOverview(
  clock: UserClock,
): Promise<SportOverview> {
  const { userId, today } = clock;
  const since = shiftDay(today, -120);
  const [settings, plan, workouts, yesterday, shorter] = await Promise.all([
    getSportSettings(userId),
    getActivePlan(userId),
    prisma.workout.findMany({
      where: { userId, date: { gte: dayToDbDate(since) } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        date: true,
        kind: true,
        title: true,
        planSessionId: true,
        durationMin: true,
        distanceKm: true,
        sets: {
          select: {
            exerciseKey: true,
            exerciseName: true,
            reps: true,
            weightKg: true,
            durationSec: true,
          },
        },
      },
    }),
    prisma.checkin.findUnique({
      where: {
        userId_date: { userId, date: dayToDbDate(shiftDay(today, -1)) },
      },
      select: { energy: true },
    }),
    acceptedShorter(userId, today),
  ]);

  const done = workouts.map((w) => ({
    date: dbDateToDay(w.date),
    planSessionId: w.planSessionId,
    kind: w.kind,
  }));
  const planned = buildWeek(
    plan?.sessions ?? [],
    done,
    today,
    plan ? localDay(plan.createdAt, clock.timeZone) : null,
  );
  const week = shorter ? shorterToday(planned) : planned;
  const tired =
    yesterday?.energy !== null &&
    yesterday?.energy !== undefined &&
    yesterday.energy <= 2;

  let todaySession: TodaySession | null = null;
  if (week.today?.session.custom) {
    // Séance de l'utilisateur : ses chiffres, sans progression ni allègement automatiques.
    todaySession = {
      ...week.today.session,
      exercises: shorter
        ? week.today.session.exercises.map(lighten)
        : week.today.session.exercises,
      moved: week.today.moved,
      light: shorter,
      lightFor: shorter ? 'sleep' : null,
    };
  } else if (week.today) {
    const light = tired || shorter;
    const keys = week.today.session.exercises.map((e) => e.key);
    const last = await lastPerformances(userId, keys);
    const exercises: Exercise[] = week.today.session.exercises.map(
      (exercise) => {
        const target = nextTargets(exercise, last.get(exercise.key) ?? null);
        return light ? lighten(target) : target;
      },
    );
    todaySession = {
      ...week.today.session,
      exercises,
      moved: week.today.moved,
      light,
      lightFor: shorter ? 'sleep' : tired ? 'energy' : null,
    };
  }
  const doneToday = sessionDoneOn(plan?.sessions ?? [], done, today);
  const todayDone =
    doneToday !== null ||
    week.days.find((d) => d.day === today)?.status === 'done';

  // Records des 30 derniers jours : chaque séance comparée à tout ce qui la précède.
  const chronological = [...workouts].reverse();
  const records: SportOverview['records'] = [];
  const previous: SetRecord[] = [];
  for (const workout of chronological) {
    const day = dbDateToDay(workout.date);
    if (day >= shiftDay(today, -30))
      for (const record of newRecords(previous, workout.sets))
        records.push({ ...record, date: day });
    previous.push(...workout.sets);
  }

  // Progrès : les 3 exercices les plus pratiqués (meilleure valeur par séance), et la distance.
  const counts = new Map<string, { name: string; count: number }>();
  for (const set of previous)
    counts.set(set.exerciseKey, {
      name: set.exerciseName,
      count: (counts.get(set.exerciseKey)?.count ?? 0) + 1,
    });
  const top = [...counts].sort((a, b) => b[1].count - a[1].count).slice(0, 3);
  const progress: SportOverview['progress'] = top.flatMap(([key, { name }]) => {
    const points: { day: LocalDay; value: number }[] = [];
    let unit: 'kg' | 'reps' | 's' = 'reps';
    for (const workout of chronological) {
      const sets = workout.sets.filter((s) => s.exerciseKey === key);
      if (sets.length === 0) continue;
      const best = bestsByExercise(sets).get(key);
      if (!best) continue;
      unit =
        best.kind === 'weight' ? 'kg' : best.kind === 'duration' ? 's' : 'reps';
      points.push({ day: dbDateToDay(workout.date), value: best.value });
    }
    return points.length >= 2 ? [{ key, name, unit, points }] : [];
  });
  const distance = chronological
    .filter((w) => w.distanceKm)
    .map((w) => ({ day: dbDateToDay(w.date), value: w.distanceKm ?? 0 }));
  if (distance.length >= 2)
    progress.push({ key: 'distance', name: '', unit: 'km', points: distance });

  return {
    settings,
    plan,
    week,
    today: todaySession,
    todayDone,
    doneToday,
    records: records.reverse().slice(0, 5),
    progress,
    history: workouts.slice(0, 30).map((w) => ({
      id: w.id,
      date: dbDateToDay(w.date),
      title: w.title,
      durationMin: w.durationMin,
      distanceKm: w.distanceKm,
      sets: w.sets.length,
      kind: w.kind,
    })),
  };
}

// ─── Enregistrer une séance ──────────────────────────────────

export type WorkoutInput = {
  date: LocalDay;
  title: string;
  planSessionId: string | null;
  durationMin: number | null;
  distanceKm: number | null;
  light: boolean;
  notes: string | null;
  source: 'APP' | 'DUMP' | 'CHECKIN';
  sets: {
    exerciseKey: string;
    exerciseName: string;
    reps: number | null;
    weightKg: number | null;
    durationSec: number | null;
  }[];
};

export type WorkoutRecap = {
  id: string;
  setsDone: number;
  records: PersonalRecord[];
  progressed: string[];
};

/**
 * Enregistre une séance (application, dump ou check-in), calcule les records battus,
 * et coche l'habitude « Sport » du module Routines si l'utilisateur en a une.
 */
export async function saveWorkout(
  userId: string,
  input: WorkoutInput,
  db: Db = prisma,
): Promise<WorkoutRecap> {
  const keys = [...new Set(input.sets.map((s) => s.exerciseKey))];
  const [plan, previous] = await Promise.all([
    input.planSessionId ? getActivePlan(userId, db) : null,
    keys.length
      ? db.workoutSet.findMany({
          where: { exerciseKey: { in: keys }, workout: { userId } },
          select: {
            exerciseKey: true,
            exerciseName: true,
            reps: true,
            weightKg: true,
            durationSec: true,
          },
        })
      : [],
  ]);
  const workout = await db.workout.create({
    data: {
      userId,
      date: dayToDbDate(input.date),
      kind: input.planSessionId ? 'PLANNED' : 'FREE',
      planId: plan?.id ?? null,
      planSessionId: input.planSessionId,
      title: input.title.slice(0, 120),
      durationMin: input.durationMin,
      distanceKm: input.distanceKm,
      light: input.light,
      source: input.source,
      notes: input.notes,
      sets: {
        create: input.sets.map((set, index) => ({ ...set, setIndex: index })),
      },
    },
    select: { id: true },
  });

  const records = newRecords(previous, input.sets);
  const before = bestsByExercise(previous);
  const progressed = [...bestsByExercise(input.sets)]
    .filter(([key, best]) => {
      const old = before.get(key);
      return old && best.kind === old.kind && best.value > old.value;
    })
    .map(([, best]) => best.exerciseName);

  // Routines : une séance faite coche l'habitude « Sport ».
  const habits = await db.habit.findMany({
    where: { userId, status: 'ACTIVE' },
    select: { id: true, name: true },
  });
  const sportHabit = habits.find((habit) => isSportHabit(habit.name));
  if (sportHabit)
    await checkHabitOn(
      userId,
      sportHabit.id,
      input.date,
      input.source === 'APP' ? 'TAP' : input.source,
      db,
    );

  return { id: workout.id, setsDone: input.sets.length, records, progressed };
}

/** Semaine en cours d'un utilisateur (pour le brief, l'accueil et le check-in). */
export async function getWeek(userId: string, today: LocalDay) {
  const [plan, workouts, user, shorter] = await Promise.all([
    getActivePlan(userId),
    prisma.workout.findMany({
      where: { userId, date: { gte: dayToDbDate(weekStart(today)) } },
      select: { date: true, planSessionId: true, kind: true },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { timeZone: true },
    }),
    acceptedShorter(userId, today),
  ]);
  const timeZone =
    user?.timeZone && isTimeZone(user.timeZone)
      ? user.timeZone
      : defaultTimeZone;
  const done = workouts.map((w) => ({
    date: dbDateToDay(w.date),
    planSessionId: w.planSessionId,
    kind: w.kind,
  }));
  const week = buildWeek(
    plan?.sessions ?? [],
    done,
    today,
    plan ? localDay(plan.createdAt, timeZone) : null,
  );
  return {
    plan,
    /** Séance du programme faite aujourd'hui (aussi un rattrapage). */
    doneToday: sessionDoneOn(plan?.sessions ?? [], done, today),
    week: shorter ? shorterToday(week) : week,
  };
}

/**
 * « Séance faite » en une coche, comme prévu au programme (on ne suit pas la séance dans l'app).
 * Cocher deux fois ne compte qu'une fois.
 */
export async function markSessionDone(
  clock: UserClock,
  sessionId: string,
): Promise<boolean> {
  const { userId, today } = clock;
  const overview = await getSportOverview(clock);
  // Celle du jour garde ses objectifs ajustés (progression, version allégée).
  const planned = overview.today?.id === sessionId ? overview.today : null;
  const session =
    planned ?? overview.plan?.sessions.find((s) => s.id === sessionId);
  if (!session) return false;
  await prisma.$transaction(async (tx) => {
    const already = await tx.workout.findFirst({
      where: { userId, planSessionId: sessionId, date: dayToDbDate(today) },
      select: { id: true },
    });
    if (already) return;
    await saveWorkout(
      userId,
      {
        date: today,
        title: session.title,
        planSessionId: session.id,
        durationMin: session.durationMin,
        distanceKm: null,
        light: planned?.light ?? false,
        notes: null,
        source: 'APP',
        sets: session.exercises.flatMap((exercise) =>
          Array.from({ length: exercise.sets }, () => ({
            exerciseKey: exercise.key,
            exerciseName: exercise.name,
            reps: exercise.reps,
            weightKg: exercise.weightKg,
            durationSec: exercise.durationSec,
          })),
        ),
      },
      tx,
    );
  });
  return true;
}

/** Cochée par erreur : la séance d'aujourd'hui est retirée, et l'habitude « Sport » avec elle. */
export async function unmarkSessionDone(
  { userId, today }: UserClock,
  sessionId: string,
): Promise<void> {
  const date = dayToDbDate(today);
  const { count } = await prisma.workout.deleteMany({
    where: { userId, planSessionId: sessionId, date },
  });
  if (count === 0) return;
  // Un autre sport fait aujourd'hui : l'habitude reste cochée.
  if (await prisma.workout.count({ where: { userId, date } })) return;
  const habits = await prisma.habit.findMany({
    where: { userId, status: 'ACTIVE' },
    select: { id: true, name: true },
  });
  const habit = habits.find((h) => isSportHabit(h.name));
  if (habit) await uncheckHabitOn(userId, habit.id, today);
}

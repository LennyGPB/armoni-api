import { describe, expect, it } from 'vitest';

import { estimateMinutes, withCustomSession } from './custom.js';
import { isSportHabit, matchesPlannedSession } from './match.js';
import { lighten, nextTargets } from './progression.js';
import { newRecords } from './records.js';
import type { Exercise, PlanSession } from './types.js';
import { buildWeek, sessionDoneOn } from './week.js';

const exercise = (extra: Partial<Exercise> = {}): Exercise => ({
  key: 'pompes',
  name: 'Pompes',
  description: '',
  kind: 'strength',
  sets: 3,
  reps: 10,
  durationSec: null,
  weightKg: null,
  restSec: 60,
  ...extra,
});

const session = (
  id: string,
  day: number,
  title = 'Haut du corps',
  focus = 'pecs, dos',
): PlanSession => ({
  id,
  day,
  title,
  focus,
  durationMin: 40,
  moment: null,
  exercises: [exercise()],
});

// Semaine du lundi 30 novembre 2026.
const PLAN = [
  session('a', 1),
  session('b', 3, 'Jambes', 'cuisses'),
  session('c', 5, 'Cardio', 'course'),
];

describe('semaine', () => {
  it('compte les séances faites et montre celle du jour', () => {
    const week = buildWeek(
      PLAN,
      [{ date: '2026-11-30', planSessionId: 'a', kind: 'PLANNED' }],
      '2026-12-02',
    );
    expect(week.today?.session.id).toBe('b');
    expect(week).toMatchObject({ done: 1, planned: 3 });
    expect(week.days[0].status).toBe('done');
  });

  it('retrouve la séance faite ce jour-là, même un rattrapage', () => {
    const done = [
      { date: '2026-12-01', planSessionId: 'a', kind: 'PLANNED' as const },
      { date: '2026-12-01', planSessionId: null, kind: 'FREE' as const },
    ];
    expect(sessionDoneOn(PLAN, done, '2026-12-01')?.id).toBe('a');
    expect(sessionDoneOn(PLAN, done, '2026-12-02')).toBeNull();
  });

  it('décale une séance ratée au prochain jour libre, sans culpabiliser', () => {
    const week = buildWeek(PLAN, [], '2026-12-01'); // mardi, lundi raté
    expect(week.today).toMatchObject({ session: { id: 'a' }, moved: true });
  });

  it("marque ratée une séance qui n'a plus de place dans la semaine", () => {
    const busy = [
      session('a', 1),
      session('b', 2),
      session('c', 3),
      session('d', 4),
      session('e', 5),
      session('f', 6),
      session('g', 7),
    ];
    const week = buildWeek(busy, [], '2026-12-03'); // jeudi : lundi → mercredi ratés
    expect(week.days.slice(0, 3).map((d) => d.status)).toEqual([
      'missed',
      'missed',
      'missed',
    ]);
    expect(week.today?.session.id).toBe('d');
  });

  it("ignore les jours d'avant le programme (ni ratés, ni à rattraper)", () => {
    const week = buildWeek(PLAN, [], '2026-12-01', '2026-12-01'); // créé mardi
    expect(week.today).toBeNull();
    expect(week.days[0].status).toBe('rest');
    expect(week.planned).toBe(2);
  });

  it('compte le sport hors programme', () => {
    const week = buildWeek(
      PLAN,
      [{ date: '2026-12-01', planSessionId: null, kind: 'FREE' }],
      '2026-12-02',
    );
    expect(week.done).toBe(1);
    expect(week.days[1].status).toBe('free');
  });
});

describe('progression', () => {
  it('ajoute une répétition quand tout a été fait', () => {
    const last = {
      sets: Array.from({ length: 3 }, () => ({
        reps: 10,
        weightKg: null,
        durationSec: null,
      })),
    };
    expect(nextTargets(exercise(), last).reps).toBe(11);
  });

  it("ajoute de la charge quand l'exercice est lesté", () => {
    const last = {
      sets: Array.from({ length: 3 }, () => ({
        reps: 10,
        weightKg: 20,
        durationSec: null,
      })),
    };
    expect(nextTargets(exercise({ weightKg: 20 }), last)).toMatchObject({
      weightKg: 22.5,
      reps: 10,
    });
  });

  it("garde le niveau si la séance n'a pas été complète", () => {
    const last = { sets: [{ reps: 8, weightKg: null, durationSec: null }] };
    expect(nextTargets(exercise(), last).reps).toBe(10);
  });

  it('allège : une série de moins, durée raccourcie', () => {
    expect(lighten(exercise({ durationSec: 60, reps: null }))).toMatchObject({
      sets: 2,
      durationSec: 45,
    });
    expect(lighten(exercise({ sets: 1 })).sets).toBe(1);
  });
});

describe('records', () => {
  const set = (weightKg: number | null, reps: number | null) => ({
    exerciseKey: 'squat',
    exerciseName: 'Squat',
    reps,
    weightKg,
    durationSec: null,
  });

  it('détecte un record battu, pas un premier essai', () => {
    expect(newRecords([set(40, 8)], [set(45, 6)])).toEqual([
      {
        exerciseKey: 'squat',
        exerciseName: 'Squat',
        kind: 'weight',
        value: 45,
      },
    ]);
    expect(newRecords([], [set(45, 6)])).toEqual([]);
    expect(newRecords([set(50, 8)], [set(45, 6)])).toEqual([]);
  });
});

describe('rattacher une séance notée', () => {
  it('à la séance prévue du jour', () => {
    const upper = session('a', 1);
    expect(matchesPlannedSession('séance pecs faite', upper)).toBe(true);
    expect(matchesPlannedSession('muscu', upper)).toBe(true);
    expect(matchesPlannedSession('séance faite', upper)).toBe(true);
    expect(matchesPlannedSession("j'ai couru 5 km", upper)).toBe(false);
    expect(
      matchesPlannedSession('course', session('c', 5, 'Cardio', 'course')),
    ).toBe(true);
  });

  it('reconnaît une habitude Sport', () => {
    expect(isSportHabit('Faire du sport')).toBe(true);
    expect(isSportHabit('Méditer')).toBe(false);
  });
});

describe("séances de l'utilisateur", () => {
  const input = {
    title: 'Pecs',
    day: 1,
    exercises: [
      {
        name: 'Développé couché',
        description: '',
        sets: 4,
        reps: 10,
        durationSec: null,
        weightKg: 40,
        restSec: 90,
      },
    ],
  };

  it('remplace la séance du même jour et garde les autres', () => {
    const next = withCustomSession(PLAN, input, '2026-12-04', 'new');
    expect(next?.map((s) => s.id)).toEqual(['new', 'b', 'c']);
    expect(next?.[0]).toMatchObject({ custom: true, since: '2026-12-04' });
    expect(next?.[0].exercises[0]).toMatchObject({
      key: 'developpe-couche',
      kind: 'strength',
    });
  });

  it('crée le programme quand il est vide', () => {
    expect(withCustomSession([], input, '2026-12-04', 'new')).toHaveLength(1);
  });

  it('modifie en gardant l’identifiant, refuse un identifiant inconnu', () => {
    const next = withCustomSession(
      PLAN,
      { ...input, day: 2 },
      '2026-12-01',
      'new',
      'a',
    );
    expect(next?.map((s) => [s.id, s.day])).toEqual([
      ['a', 2],
      ['b', 3],
      ['c', 5],
    ]);
    expect(withCustomSession(PLAN, input, '2026-12-01', 'new', 'x')).toBeNull();
  });

  it('ajoutée en cours de semaine pour un jour passé : ni ratée, ni à rattraper', () => {
    const next = withCustomSession([], input, '2026-12-04', 'new') ?? [];
    const week = buildWeek(next, [], '2026-12-04', '2026-11-01');
    expect(week.today).toBeNull();
    expect(week.planned).toBe(0);
    expect(week.days.every((d) => d.status === 'rest')).toBe(true);
  });

  it('estime la durée', () => {
    expect(estimateMinutes(input.exercises)).toBe(10);
  });
});

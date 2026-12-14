import { describe, expect, it } from 'vitest';

import { unknownNumbers } from '../brain/answer.js';
import { fixtureDataset } from '../brain/fixture.js';
import { shiftDay } from '../daily/day.js';

import {
  computeReviewFacts,
  modelFacts,
  reviewFactsSchema,
  reviewWeekStart,
  type ReviewProgress,
} from './facts.js';

// Dimanche 6 décembre 2026 : revue de la semaine du lundi 30 novembre.
const SUNDAY = '2026-12-06';
const WEEK = '2026-11-30';

const progress: ReviewProgress = {
  xpWeek: 140,
  level: 4,
  streakDays: 12,
  questsDone: [{ title: 'En mouvement', xp: 65 }],
  questsFailed: [{ title: 'READING_DAYS' }],
  badges: ['firstBook'],
};

function facts(
  overrides: Parameters<typeof fixtureDataset>[0] = {},
  postponed = new Map<string, number>(),
) {
  return computeReviewFacts({
    ds: fixtureDataset({ today: SUNDAY, ...overrides }),
    weekStart: WEEK,
    postponed,
    progress,
    nextWeek: { mealPlanReady: false, envelope: 15000 },
  });
}

describe('disponibilité', () => {
  it("s'ouvre le dimanche à l'heure du check-in, reste ouverte le lundi", () => {
    expect(reviewWeekStart(SUNDAY, '20:59', '21:00')).toBeNull();
    expect(reviewWeekStart(SUNDAY, '21:00', '21:00')).toBe(WEEK);
    expect(reviewWeekStart('2026-12-07', '08:00', '21:00')).toBe(WEEK);
    expect(reviewWeekStart('2026-12-07', '23:30', '21:00')).toBe(WEEK);
    expect(reviewWeekStart('2026-12-08', '10:00', '21:00')).toBeNull();
    expect(reviewWeekStart('2026-12-05', '22:00', '21:00')).toBeNull();
  });
});

describe('chiffres de la semaine', () => {
  const f = facts();
  const figure = (key: string) => f.figures.find((x) => x.key === key);

  it("compare chaque module à la semaine d'avant", () => {
    // Dépenses du 1er et du 2 décembre ; le brunch du 23 novembre est la semaine d'avant.
    expect(figure('spent')).toMatchObject({
      current: 2350 + 1800 + 6420,
      previous: 3100,
      unit: 'money',
    });
    expect(figure('workouts')).toMatchObject({ current: 1, previous: 3 });
    expect(figure('readingDays')?.current).toBe(2);
    expect(figure('tasksDone')).toMatchObject({ current: 0, previous: 0 });
  });

  it("n'affiche que les modules actifs", () => {
    const keys = facts({ modules: [] }).figures.map((x) => x.key);
    expect(keys).toEqual(['tasksDone', 'checkins']);
  });

  it('relève la meilleure habitude et le premier poste de dépense', () => {
    expect(f.highlights.bestHabit).toEqual({ name: 'Méditation', checks: 4 });
    expect(f.highlights.topCategory).toEqual({
      category: 'groceries',
      amount: 6420,
    });
  });

  it('garde la progression et la semaine suivante', () => {
    expect(f.progress?.xpWeek).toBe(140);
    expect(f.nextWeek.trips).toEqual([]);
    expect(f.nextWeek.envelope).toBe(15000);
    expect(f.nextWeek.mealPlanReady).toBe(false);
  });
});

describe('ce qui traîne', () => {
  it('retient les tâches très en retard ou reportées plusieurs fois', () => {
    const tasks = [
      {
        id: 'old',
        title: 'Ranger la cave',
        status: 'TODO' as const,
        day: shiftDay(SUNDAY, -10),
        time: null,
        doneDay: null,
      },
      {
        id: 'moved',
        title: 'Appeler la banque',
        status: 'TODO' as const,
        day: shiftDay(SUNDAY, -1),
        time: null,
        doneDay: null,
      },
      {
        id: 'fresh',
        title: 'Courses',
        status: 'TODO' as const,
        day: shiftDay(SUNDAY, -2),
        time: null,
        doneDay: null,
      },
    ];
    const f = facts({ tasks }, new Map([['moved', 3]]));
    expect(
      f.lingering.tasks.map((t) => [t.id, t.overdueDays, t.postponed]),
    ).toEqual([
      ['moved', 1, 3],
      ['old', 10, 0],
    ]);
  });

  it("propose d'alléger une habitude peu tenue", () => {
    const habit = {
      ...fixtureDataset().habits[0],
      id: 'h2',
      name: 'Yoga',
      startDay: shiftDay(SUNDAY, -60),
      checks: [shiftDay(SUNDAY, -3)],
      targetMinutes: 20,
    };
    const f = facts({ habits: [habit] });
    expect(f.lingering.habits).toMatchObject([
      { id: 'h2', adjustment: { kind: 'frequency', timesPerWeek: 3 } },
    ]);
  });

  it('ne repropose pas une suggestion ignorée récemment', () => {
    const habit = {
      ...fixtureDataset().habits[0],
      startDay: shiftDay(SUNDAY, -60),
      checks: [],
      adjustDismissedDay: shiftDay(SUNDAY, -5),
    };
    expect(facts({ habits: [habit] }).lingering.habits).toEqual([]);
  });
});

describe('observations', () => {
  it('rien sans assez de données', () => {
    expect(facts().observations).toEqual([]);
  });

  it('relève le moment de lecture dominant avec assez de sessions', () => {
    const readings = Array.from({ length: 10 }, (_, i) => ({
      id: `r${i}`,
      day: shiftDay(SUNDAY, -i * 2),
      hour: i < 8 ? 7 : 21,
      book: 'Sapiens',
      bookId: null,
      pages: 10,
    }));
    expect(facts({ readings }).observations).toEqual([
      { kind: 'readingMoment', moment: 'morning', percent: 80, samples: 10 },
    ]);
  });

  it('relève les dépenses du week-end seulement au-delà de 60 %', () => {
    const expenses = Array.from({ length: 8 }, (_, i) => ({
      id: `e${i}`,
      // Samedis et dimanches des 4 dernières semaines.
      day: shiftDay(SUNDAY, -(Math.floor(i / 2) * 7) - (i % 2)),
      category: 'leisure',
      amount: 2000,
      label: 'Sortie',
    }));
    expect(facts({ expenses }).observations).toContainEqual({
      kind: 'weekendSpending',
      percent: 100,
      samples: 8,
    });
  });
});

describe("ce que voit l'IA", () => {
  it('montants en unités, et un résumé fidèle passe la vérification', () => {
    const f = facts();
    const data = modelFacts(f);
    expect(data.figures.find((x) => x.key === 'spent')?.thisWeek).toBe(
      '105.70',
    );
    expect(
      unknownNumbers('Tu as dépensé 105,70 € et gagné 140 XP.', [data], ''),
    ).toEqual([]);
    expect(unknownNumbers('Tu as dépensé 120 € de plus.', [data], '')).toEqual([
      120,
    ]);
  });

  it('le JSON stocké se relit', () => {
    const f = facts();
    expect(reviewFactsSchema.parse(JSON.parse(JSON.stringify(f)))).toEqual(f);
  });
});

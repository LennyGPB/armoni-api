import { describe, expect, it } from 'vitest';

import { buildCheckinSteps } from './checkin.js';

const book = { id: 'b1', title: 'Dune' };
const task = { id: 't1', title: 'Courses', time: null };

describe('questions du check-in', () => {
  it('garde toujours humeur, énergie et « Autre chose ? »', () => {
    expect(
      buildCheckinSteps({ modules: [], currentBook: null, todoTasks: [] }).map(
        (s) => s.kind,
      ),
    ).toEqual(['mood', 'energy', 'more']);
  });

  it("ajoute la Lecture seulement si le module est actif ET qu'un livre est en cours", () => {
    const kinds = (
      modules: ('READING' | 'SPORT')[],
      currentBook: typeof book | null,
    ) =>
      buildCheckinSteps({ modules, currentBook, todoTasks: [] }).map(
        (s) => s.kind,
      );
    expect(kinds(['READING'], book)).toEqual([
      'mood',
      'energy',
      'reading',
      'more',
    ]);
    expect(kinds(['READING'], null)).toEqual(['mood', 'energy', 'more']);
    expect(kinds(['SPORT'], book)).toEqual(['mood', 'energy', 'more']);
  });

  it('ajoute les habitudes pas encore cochées si Routines est actif', () => {
    const habit = { id: 'h1', name: 'Méditer' };
    const kinds = (modules: ('ROUTINES' | 'READING')[]) =>
      buildCheckinSteps({
        modules,
        currentBook: null,
        todoTasks: [],
        pendingHabits: [habit],
      }).map((s) => s.kind);
    expect(kinds(['ROUTINES'])).toEqual(['mood', 'energy', 'habits', 'more']);
    expect(kinds(['READING'])).toEqual(['mood', 'energy', 'more']);
  });

  it("demande « Séance faite ? » si une séance était prévue et n'est pas faite", () => {
    const steps = buildCheckinSteps({
      modules: ['SPORT'],
      currentBook: null,
      todoTasks: [],
      pendingWorkout: { id: 's1', title: 'Haut du corps' },
    });
    expect(steps.map((s) => s.kind)).toEqual([
      'mood',
      'energy',
      'workout',
      'more',
    ]);
  });

  it('demande si le repas prévu a été cuisiné (Alimentation)', () => {
    const steps = buildCheckinSteps({
      modules: ['FOOD'],
      currentBook: null,
      todoTasks: [],
      pendingMeal: { id: 'm1', title: 'Curry de légumes' },
    });
    expect(steps.map((s) => s.kind)).toEqual([
      'mood',
      'energy',
      'meal',
      'more',
    ]);
  });

  it('demande les dépenses du jour si Budget est actif', () => {
    const steps = buildCheckinSteps({
      modules: ['BUDGET'],
      currentBook: null,
      todoTasks: [],
    });
    expect(steps.map((s) => s.kind)).toEqual([
      'mood',
      'energy',
      'expenses',
      'more',
    ]);
  });

  it('ajoute les tâches restées à faire, avant « Autre chose ? »', () => {
    const steps = buildCheckinSteps({
      modules: ['READING'],
      currentBook: book,
      todoTasks: [task],
    });
    expect(steps.map((s) => s.kind)).toEqual([
      'mood',
      'energy',
      'reading',
      'tasks',
      'more',
    ]);
    expect(steps[3]).toEqual({ kind: 'tasks', tasks: [task] });
  });
});

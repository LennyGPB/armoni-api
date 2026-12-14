import { describe, expect, it } from 'vitest';

import type { BriefFacts } from '../daily/facts-schema.js';

import { checkBriefFidelity } from './fidelity.js';

const facts: BriefFacts = {
  date: '2026-11-27',
  weekday: 'vendredi',
  firstName: 'Léa',
  tasks: [
    {
      id: 't1',
      title: 'Appeler le dentiste',
      time: '09:30',
      done: false,
      module: null,
    },
    { id: 't2', title: 'Courses', time: null, done: false, module: null },
  ],
  overdue: [{ id: 't3', title: 'Envoyer la facture', day: '2026-11-25' }],
  yesterday: { mood: 'fatigante', energy: 2, postponedTasks: 1 },
  modules: [
    {
      module: 'READING',
      priority: 2,
      facts: {
        currentBook: 'Dune',
        author: 'Frank Herbert',
        progressPercent: 40,
        eveningsLeft: 6,
      },
    },
  ],
};

const brief = (
  text: string,
  highlights: { module: 'READING' | 'TASKS'; text: string }[] = [],
) => checkBriefFidelity({ greeting: 'Salut Léa', text, highlights }, facts);

describe('fidélité du brief', () => {
  it('accepte ce qui vient des faits', () => {
    expect(
      brief(
        'Vendredi tranquille, 2 tâches. « Appeler le dentiste » à 09:30. Tu en es à 40 % de « Dune », encore 6 soirs.',
        [{ module: 'READING', text: '« Dune » à 40 %' }],
      ),
    ).toEqual([]);
  });

  it('refuse un nombre inventé', () => {
    expect(brief('Tu as lu 120 pages de « Dune ».')).toContainEqual({
      kind: 'number',
      value: '120',
    });
  });

  it('refuse un horaire inventé, quel que soit le format', () => {
    expect(brief('Rendez-vous à 14h30.')).toContainEqual({
      kind: 'time',
      value: '14:30',
    });
    expect(brief('Le dentiste à 9h30.')).toEqual([]);
  });

  it('refuse un titre absent des faits', () => {
    expect(brief('Et si tu commençais « Le Petit Prince » ?')).toContainEqual({
      kind: 'title',
      value: 'le petit prince',
    });
  });

  it('vérifie aussi les points mis en avant', () => {
    expect(
      brief('Belle journée.', [{ module: 'TASKS', text: '3 rendez-vous' }]),
    ).toContainEqual({
      kind: 'number',
      value: '3',
    });
  });

  it('limite la longueur, plus courte quand les faits sont vides', () => {
    const long = Array.from({ length: 95 }, () => 'mot').join(' ');
    expect(brief(long)).toContainEqual({ kind: 'length', words: 95, max: 90 });
    const empty: BriefFacts = {
      ...facts,
      tasks: [],
      overdue: [],
      modules: [],
      yesterday: null,
    };
    const fifty = Array.from({ length: 50 }, () => 'mot').join(' ');
    expect(
      checkBriefFidelity(
        { greeting: 'Salut', text: fifty, highlights: [] },
        empty,
      ),
    ).toContainEqual({ kind: 'length', words: 50, max: 45 });
  });

  it("garde la première phrase courte (c'est le titre)", () => {
    expect(
      brief(
        'Dimanche tranquille en perspective, tu peux le prendre à ton rythme. Bonne journée.',
      ),
    ).toContainEqual({ kind: 'headline', words: 11 });
    expect(brief('Dimanche tout en douceur. Prends ton temps.')).toEqual([]);
  });

  it('limite le nombre de phrases', () => {
    expect(brief('Un. Deux. Trois. Quatre. Cinq.')).toContainEqual({
      kind: 'sentences',
      count: 5,
    });
  });
});

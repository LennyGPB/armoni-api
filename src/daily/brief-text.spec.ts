import { describe, expect, it } from 'vitest';

import { briefSegments, splitSentences } from './brief-text.js';
import type { BriefFacts } from './facts-schema.js';

const facts: BriefFacts = {
  date: '2026-11-29',
  weekday: 'dimanche',
  firstName: null,
  tasks: [],
  overdue: [{ id: 't1', title: 'Manifester', day: '2026-11-25' }],
  yesterday: null,
  modules: [
    {
      module: 'READING',
      priority: 2,
      facts: {
        currentBook: 'Atomic Habits',
        currentBookId: 'b1',
        progressPercent: 0,
      },
    },
  ],
};

describe('texte du brief', () => {
  it('découpe en phrases', () => {
    expect(
      splitSentences(
        'Ce dimanche démarre tranquille. Seule « Manifester » traîne ! Bonne journée…',
      ),
    ).toEqual([
      'Ce dimanche démarre tranquille.',
      'Seule « Manifester » traîne !',
      'Bonne journée…',
    ]);
  });

  it('relie les titres cités à leur tâche ou à leur livre', () => {
    const links = briefSegments(
      "« Manifester » traîne, et « Atomic Habits » t'attend depuis 4 jours.",
      facts,
    )
      .filter((segment) => segment.strong)
      .map((segment) => [segment.text, segment.link]);
    expect(links).toEqual([
      ['« Manifester »', { kind: 'task', id: 't1' }],
      ['« Atomic Habits »', { kind: 'book', id: 'b1' }],
      ['4 jours', undefined],
    ]);
  });
});

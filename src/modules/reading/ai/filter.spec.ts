import { describe, expect, it } from 'vitest';

import { filterRecommendations, type VerifiedProposal } from './filter.js';

const p = (
  category: VerifiedProposal['category'],
  bookId: string | null,
): VerifiedProposal => ({
  category,
  reason: 'r',
  bookId,
});

describe('filterRecommendations', () => {
  it('écarte les introuvables, la bibliothèque, les refus et les doublons', () => {
    const result = filterRecommendations(
      [
        p('GOAL', 'a'),
        p('GOAL', null),
        p('GOAL', 'lib'),
        p('WORK', 'a'),
        p('WORK', 'b'),
        p('PLEASURE', 'c'),
      ],
      new Set(['lib']),
    );
    expect(result.kept.map((k) => k.bookId)).toEqual(['a', 'b', 'c']);
    expect(result.rejected).toBe(3);
  });

  it('signale les catégories sous le minimum de 2', () => {
    const result = filterRecommendations(
      [
        p('GOAL', 'a'),
        p('GOAL', 'b'),
        p('WORK', 'c'),
        p('PLEASURE', 'd'),
        p('PLEASURE', 'e'),
      ],
      new Set(),
    );
    expect(result.missing).toEqual(['WORK']);
  });

  it('garde au plus 4 recos par catégorie', () => {
    const result = filterRecommendations(
      ['a', 'b', 'c', 'd', 'e'].map((id) => p('GOAL', id)),
      new Set(),
    );
    expect(result.kept).toHaveLength(4);
    expect(result.rejected).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';

import {
  authorMatches,
  findBestTitleMatch,
  normalizeTitle,
  titleScore,
} from './match.js';

describe('normalizeTitle', () => {
  it('ignore casse, accents, ponctuation et ligatures', () => {
    expect(normalizeTitle('L’Étranger !')).toBe('l etranger');
    expect(normalizeTitle('Œdipe roi')).toBe('oedipe roi');
  });
});

describe('titleScore', () => {
  it('reconnaît un titre identique malgré les articles et accents', () => {
    expect(titleScore('le petit prince', 'Le Petit Prince')).toBe(1);
    expect(titleScore("l'etranger", "L'Étranger")).toBe(1);
  });

  it('accepte un titre partiel aligné sur des mots', () => {
    expect(titleScore('dune', 'Dune - Tome 1')).toBe(0.9);
    expect(
      titleScore('Sapiens', "Sapiens : Une brève histoire de l'humanité"),
    ).toBe(0.9);
  });

  it('ne confond pas des titres différents', () => {
    expect(titleScore('dune', 'Dunkerque')).toBeLessThan(0.6);
    expect(titleScore('le petit prince', 'Le Prince')).toBeLessThan(0.9);
  });

  it('refuse les titres trop courts pour une correspondance partielle', () => {
    expect(titleScore('it', 'It Ends with Us')).toBeLessThan(0.6);
  });
});

describe('findBestTitleMatch', () => {
  const library = [
    { id: '1', title: 'Dune' },
    { id: '2', title: 'Le Petit Prince' },
    { id: '3', title: 'Atomic Habits' },
  ];

  it('trouve le meilleur livre de la bibliothèque', () => {
    expect(
      findBestTitleMatch('petit prince', library, (b) => b.title)?.id,
    ).toBe('2');
    expect(
      findBestTitleMatch('atomic habit', library, (b) => b.title)?.id,
    ).toBe('3');
  });

  it('renvoie null sans correspondance suffisante', () => {
    expect(findBestTitleMatch('Sapiens', library, (b) => b.title)).toBeNull();
  });
});

describe('authorMatches', () => {
  it('compare les noms de famille, tolère un auteur inconnu', () => {
    expect(authorMatches('Camus', ['Albert Camus'])).toBe(true);
    expect(authorMatches('Herbert', ['Albert Camus'])).toBe(false);
    expect(authorMatches(null, ['Albert Camus'])).toBe(true);
  });
});

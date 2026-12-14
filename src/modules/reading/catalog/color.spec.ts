import { describe, expect, it } from 'vitest';

import { bookTint, HEX_COLOR } from './color.js';

describe('bookTint', () => {
  it('renvoie une couleur hexadécimale', () => {
    expect(bookTint(120, 80, 40)).toMatch(HEX_COLOR);
  });

  it('garde un gris pour une couverture neutre', () => {
    expect(bookTint(128, 128, 128)).toBe('#808080');
  });

  it('assombrit une couverture presque blanche et éclaircit une presque noire', () => {
    expect(bookTint(250, 250, 250)).toBe('#b8b8b8');
    expect(bookTint(5, 5, 5)).toBe('#666666');
  });
});

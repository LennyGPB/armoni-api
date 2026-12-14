import { describe, expect, it } from 'vitest';

import { cleanDescription } from './clean.js';

describe('cleanDescription', () => {
  it('retire les encarts promotionnels entre astérisques', () => {
    expect(
      cleanDescription(
        '***COMING 9TH DECEMBER 2025 - THE ATOMIC HABITS WORKBOOK. PREORDER NOW*** The #1 bestseller. No matter your goals, Atomic Habits offers a proven framework.',
      ),
    ).toBe(
      'The #1 bestseller. No matter your goals, Atomic Habits offers a proven framework.',
    );
  });

  it("garde la mise en forme Markdown quand ce n'est pas un encart", () => {
    expect(
      cleanDescription(
        'Le roman culte ***Dune***, enfin *réédité* en **poche**.',
      ),
    ).toBe('Le roman culte ***Dune***, enfin *réédité* en **poche**.');
  });

  it('convertit le HTML en Markdown et décode les entités', () => {
    expect(
      cleanDescription(
        '<p><b>Dune</b> est un roman &amp; une <i>saga</i> culte.</p>',
      ),
    ).toBe('**Dune** est un roman & une *saga* culte.');
  });

  it('retire les phrases entièrement en majuscules', () => {
    expect(
      cleanDescription(
        'THE INSTANT NEW YORK TIMES BESTSELLER! Un livre doux sur le temps qui passe.',
      ),
    ).toBe('Un livre doux sur le temps qui passe.');
  });

  it("garde les paragraphes et renvoie null s'il ne reste rien", () => {
    expect(
      cleanDescription(
        'Premier paragraphe assez long.<br><br>Second paragraphe ici.',
      ),
    ).toBe('Premier paragraphe assez long.\n\nSecond paragraphe ici.');
    expect(cleanDescription('***PREORDER NOW***')).toBeNull();
    expect(cleanDescription(null)).toBeNull();
  });
});

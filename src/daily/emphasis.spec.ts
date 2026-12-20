import { describe, expect, it } from 'vitest';

import { emphasizeFacts } from './emphasis.js';

const strong = (text: string) =>
  emphasizeFacts(text)
    .filter((segment) => segment.strong)
    .map((segment) => segment.text);

describe('mots importants du brief', () => {
  it('met en avant titres, horaires et chiffres avec leur unité', () => {
    expect(
      strong(
        'Seule « Manifester » traîne depuis 4 jours. Rendez-vous à 09:30, et « Dune » est à 40 %.',
      ),
    ).toEqual(['« Manifester »', '4 jours', '09:30', '« Dune »', '40 %']);
  });

  it("gère l'anglais et le format 14h30", () => {
    expect(
      strong('You have 2 tasks, “Gym” at 07:00 and lunch at 12h30.'),
    ).toEqual(['2 tasks', '“Gym”', '07:00', '12h30']);
  });

  it('ne coupe pas un mot à apostrophe', () => {
    expect(strong("3 habitudes sur 6 aujourd'hui")).toEqual([
      '3 habitudes',
      '6',
    ]);
  });

  it("reconstitue le texte à l'identique", () => {
    const text = "Rien de prévu aujourd'hui, profite.";
    expect(emphasizeFacts(text)).toEqual([{ text, strong: false }]);
  });
});

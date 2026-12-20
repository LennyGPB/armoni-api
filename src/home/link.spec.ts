import { describe, expect, it } from 'vitest';

import { moveTripPause, nextPauses } from '../modules/routines/service.js';
import { mergeTastes } from '../modules/food/tastes.js';
import { readFoodSettings } from '../modules/food/types.js';
import { answerId, pickLink, type LinkFacts } from './link.js';

const today = '2026-12-20';
const none = new Set<string>();
const calm: LinkFacts = {
  today,
  night: null,
  sleepGoalMin: 480,
  session: null,
  outing: null,
  dinner: null,
  trips: [],
  activeHabits: 3,
  dates: [],
  gift: null,
};
const session = { durationMin: 45, shorterMin: 30, light: false };
const trip = {
  id: 't',
  title: 'Lisbonne',
  from: '2026-12-22',
  to: '2026-12-26',
};
const date = {
  id: 'd',
  title: 'Anniversaire',
  kind: 'birthday',
  next: '2026-12-24',
  inDays: 4,
};

describe('proposition du jour', () => {
  it('rien à proposer un jour ordinaire', () => {
    expect(pickLink(calm, none)).toBeNull();
    expect(pickLink({ ...calm, session }, none)).toBeNull();
  });

  it('mauvaise nuit : séance plus courte, sauf si courte ou déjà allégée', () => {
    const night = { durationMin: 300, quality: null };
    expect(pickLink({ ...calm, night, session }, none)).toMatchObject({
      kind: 'SLEEP',
      from: 45,
      to: 30,
    });
    expect(
      pickLink(
        { ...calm, night: { durationMin: null, quality: 1 }, session },
        none,
      )?.kind,
    ).toBe('SLEEP');
    expect(
      pickLink(
        { ...calm, night: { durationMin: 450, quality: 2 }, session },
        none,
      ),
    ).toBeNull();
    expect(
      pickLink({ ...calm, night, session: { ...session, light: true } }, none),
    ).toBeNull();
    expect(
      pickLink(
        { ...calm, night, session: { ...session, durationMin: 20 } },
        none,
      ),
    ).toBeNull();
  });

  it('voyage : trois jours avant au plus, et la pause ne touche pas le passé', () => {
    expect(pickLink({ ...calm, trips: [trip] }, none)).toMatchObject({
      kind: 'TRIP',
      from: '2026-12-22',
      to: '2026-12-26',
    });
    expect(
      pickLink({ ...calm, trips: [{ ...trip, from: '2026-12-24' }] }, none),
    ).toBeNull();
    expect(
      pickLink({ ...calm, trips: [{ ...trip, from: '2026-12-18' }] }, none),
    ).toMatchObject({ from: today });
    expect(
      pickLink({ ...calm, trips: [{ ...trip, to: trip.from }] }, none),
    ).toBeNull();
    expect(
      pickLink({ ...calm, trips: [trip], activeHabits: 0 }, none),
    ).toBeNull();
  });

  it('déjà répondu : passe à la suivante, jamais la même', () => {
    const facts = { ...calm, trips: [trip], dates: [date], gift: 'Un livre' };
    const first = pickLink(facts, none)!;
    expect(first.kind).toBe('TRIP');
    expect(pickLink(facts, new Set([answerId(first)]))).toMatchObject({
      kind: 'GIFT',
      gift: 'Un livre',
    });
  });

  it('sortie ce soir : seulement si un dîner est prévu', () => {
    const outing = { id: 'w', text: 'Resto' };
    expect(pickLink({ ...calm, outing }, none)).toBeNull();
    expect(
      pickLink({ ...calm, outing, dinner: { id: 'm', title: 'Soupe' } }, none),
    ).toMatchObject({ kind: 'OUTING', mealId: 'm' });
  });
});

describe('pause de voyage', () => {
  const pause = { from: '2026-12-18', to: '2026-12-26', trip: 't' };
  const past = { from: '2026-11-01', to: '2026-11-05', trip: 't' };

  it('suit les nouvelles dates, sans toucher aux jours passés', () => {
    const dates = { from: '2026-12-23', to: '2026-12-28' };
    expect(moveTripPause([past, pause], 't', dates, today)).toEqual([
      past,
      { ...pause, to: '2026-12-28' },
    ]);
    const ahead = { ...pause, from: '2026-12-22' };
    expect(moveTripPause([ahead], 't', dates, today)).toEqual([
      { ...dates, trip: 't' },
    ]);
  });

  it('voyage annulé : la pause s’arrête (ou n’a jamais eu lieu)', () => {
    expect(moveTripPause([past, pause], 't', null, today)).toEqual([
      past,
      { ...pause, to: '2026-12-19' },
    ]);
    expect(
      moveTripPause([{ ...pause, from: '2026-12-22' }], 't', null, today),
    ).toEqual([]);
  });

  it('reprise à la main pendant le voyage', () => {
    expect(nextPauses([pause], 'ACTIVE', today)).toEqual([
      { ...pause, to: '2026-12-19' },
    ]);
    expect(nextPauses([past], 'ACTIVE', today)).toEqual([past]);
  });
});

describe('cuisiner à deux', () => {
  it('additionne régimes, allergies et refus', () => {
    const merged = mergeTastes(
      readFoodSettings({ diet: 'omnivore', avoid: 'arachide', people: 2 }),
      readFoodSettings({
        diet: 'vegetarian',
        avoid: 'lait',
        dislikes: 'olives',
      }),
    );
    expect(merged).toMatchObject({
      diet: 'vegetarian',
      avoid: 'arachide, lait',
      dislikes: 'olives',
      people: 2,
    });
  });
});

import { describe, expect, it } from 'vitest';

import {
  applyReadingEvent,
  eveningsLeft,
  progressOf,
  type ReadingState,
} from './progress.js';

const now = new Date('2026-11-25T20:00:00Z');
const fresh: ReadingState = {
  status: 'TO_READ',
  progressPages: null,
  progressPercent: null,
  startedAt: null,
  finishedAt: null,
};

describe('applyReadingEvent', () => {
  it("« j'ai lu 20 pages » ajoute des pages et démarre le livre", () => {
    const next = applyReadingEvent(
      { ...fresh, progressPages: 30 },
      { kind: 'pages_read', pages: 20 },
      400,
      now,
    );
    expect(next).toMatchObject({
      status: 'READING',
      progressPages: 50,
      progressPercent: 13,
      startedAt: now,
    });
  });

  it("« j'en suis à la page 150 » fixe la progression, sans dépasser le total", () => {
    expect(
      applyReadingEvent(fresh, { kind: 'at_page', page: 150 }, 300, now)
        .progressPages,
    ).toBe(150);
    expect(
      applyReadingEvent(fresh, { kind: 'at_page', page: 999 }, 300, now)
        .progressPages,
    ).toBe(300);
  });

  it('« je suis à 45 % » calcule les pages si le total est connu', () => {
    expect(
      applyReadingEvent(fresh, { kind: 'percent', percent: 45 }, 200, now),
    ).toMatchObject({
      progressPercent: 45,
      progressPages: 90,
    });
  });

  it("« j'ai fini » passe à lu, 100 %, avec la date de fin", () => {
    expect(
      applyReadingEvent(
        { ...fresh, status: 'READING' },
        { kind: 'finished' },
        320,
        now,
      ),
    ).toMatchObject({
      status: 'READ',
      progressPercent: 100,
      progressPages: 320,
      finishedAt: now,
    });
  });

  it("« j'abandonne » et « j'ai commencé »", () => {
    expect(
      applyReadingEvent(fresh, { kind: 'abandoned' }, null, now).status,
    ).toBe('ABANDONED');
    const started = applyReadingEvent(fresh, { kind: 'started' }, null, now);
    expect(started).toMatchObject({ status: 'READING', startedAt: now });
  });

  it('garde la date de début existante', () => {
    const startedAt = new Date('2026-11-01T00:00:00Z');
    expect(
      applyReadingEvent(
        { ...fresh, status: 'READING', startedAt },
        { kind: 'pages_read', pages: 5 },
        null,
        now,
      ).startedAt,
    ).toBe(startedAt);
  });
});

describe('relecture et fin automatique', () => {
  it('une progression sur un livre lu le repasse en cours (relecture)', () => {
    const read: ReadingState = {
      ...fresh,
      status: 'READ',
      progressPercent: 100,
      finishedAt: now,
    };
    expect(
      applyReadingEvent(read, { kind: 'at_page', page: 50 }, 88, now),
    ).toMatchObject({
      status: 'READING',
      progressPages: 50,
      finishedAt: null,
    });
  });

  it('atteindre la dernière page marque le livre comme lu', () => {
    expect(
      applyReadingEvent(fresh, { kind: 'at_page', page: 300 }, 300, now),
    ).toMatchObject({
      status: 'READ',
      progressPercent: 100,
      finishedAt: now,
    });
  });
});

describe('progressOf', () => {
  it('utilise le pourcentage, sinon les pages', () => {
    expect(progressOf({ progressPercent: 40, progressPages: null }, null)).toBe(
      40,
    );
    expect(progressOf({ progressPercent: null, progressPages: 50 }, 200)).toBe(
      25,
    );
    expect(
      progressOf({ progressPercent: null, progressPages: null }, 200),
    ).toBe(0);
  });
});

describe('eveningsLeft', () => {
  const day = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);

  it('se base sur le rythme des 14 derniers jours', () => {
    // 140 pages depuis 14 jours = 10 pages/jour ; 300 - 100 = 200 restantes → 20 soirs.
    expect(
      eveningsLeft({
        pageCount: 300,
        progressPages: 100,
        progressPercent: null,
        recentSessions: [
          { pages: 40, date: day(13) },
          { pages: 60, date: day(7) },
          { pages: 40, date: day(1) },
        ],
        now,
      }),
    ).toBe(20);
  });

  it("ne dilue pas une lecture commencée aujourd'hui sur deux semaines", () => {
    // 30 pages aujourd'hui → 30 pages/jour ; 387 restantes → 13 soirs (et non 181).
    expect(
      eveningsLeft({
        pageCount: 587,
        progressPages: 200,
        progressPercent: null,
        recentSessions: [{ pages: 30, date: day(0) }],
        now,
      }),
    ).toBe(13);
  });

  it('sans historique, utilise le rythme déclaré', () => {
    expect(
      eveningsLeft({
        pageCount: 400,
        progressPages: 0,
        progressPercent: null,
        recentSessions: [],
        now,
        pace: 'weekly',
      }),
    ).toBe(10);
  });

  it('renvoie null si le nombre de pages est inconnu, 0 si fini', () => {
    expect(
      eveningsLeft({
        pageCount: null,
        progressPages: 10,
        progressPercent: null,
        recentSessions: [],
        now,
      }),
    ).toBeNull();
    expect(
      eveningsLeft({
        pageCount: 100,
        progressPages: 100,
        progressPercent: null,
        recentSessions: [],
        now,
      }),
    ).toBe(0);
  });
});

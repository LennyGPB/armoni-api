import { describe, expect, it } from 'vitest';

import {
  citedRefs,
  displayText,
  pickSources,
  stripRefs,
  unknownNumbers,
} from './answer.js';
import {
  activityCount,
  correlate,
  dayPlan,
  envelopeStatus,
  expenseTotals,
  habitStatus,
  patterns,
  resolvePeriod,
} from './compute.js';
import { FIXTURE_TODAY, fixtureDataset } from './fixture.js';
import { latestDocs, normalize, scoreDoc, searchDocs } from './search.js';
import { suggestionsFor } from './suggestions.js';
import type { BrainSource } from './tools.js';

const ds = fixtureDataset();

describe('search', () => {
  it('ignore accents, casse et apostrophes', () => {
    expect(normalize('L’Été à Kyōto !')).toBe('l ete a kyoto');
  });

  it('trouve par le sens via plusieurs termes (Japon → Kyoto)', () => {
    const hits = searchDocs(ds.docs, ['japon', 'japan', 'kyoto']);
    expect(hits.map((doc) => doc.id).sort()).toEqual(['n1', 'trip1']);
  });

  it('compte double un terme du titre', () => {
    const inTitle = scoreDoc({ title: 'Kyoto', text: '' }, ['kyoto']);
    const inBody = scoreDoc({ title: 'Notes', text: 'kyoto' }, ['kyoto']);
    expect(inTitle).toBeGreaterThan(inBody);
  });

  it("rapproche les formes d'un même mot (méditer / méditation)", () => {
    expect(
      scoreDoc({ title: 'Méditation du matin', text: '' }, ['méditer']),
    ).toBeGreaterThan(0);
  });

  it('ne renvoie rien quand rien ne correspond', () => {
    expect(searchDocs(ds.docs, ['islande', 'reykjavik'])).toEqual([]);
  });

  it('filtre par type et par dates ; un élément ajouté est trouvable tout de suite', () => {
    const docs = [
      ...ds.docs,
      {
        id: 'new',
        kind: 'note' as const,
        title: 'Kyoto en hiver',
        text: '',
        day: FIXTURE_TODAY,
        href: null,
      },
    ];
    expect(
      searchDocs(docs, ['kyoto'], { kinds: ['note'], from: FIXTURE_TODAY }).map(
        (d) => d.id,
      ),
    ).toEqual(['new']);
    expect(latestDocs(docs, { kinds: ['note'], limit: 1 })[0].id).toBe('new');
  });
});

describe('compute', () => {
  it('résout les périodes (semaine du lundi, mois précédent)', () => {
    expect(resolvePeriod('this_week', FIXTURE_TODAY)).toEqual({
      from: '2026-11-30',
      to: FIXTURE_TODAY,
    });
    expect(resolvePeriod('last_month', FIXTURE_TODAY)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(
      resolvePeriod('custom', FIXTURE_TODAY, {
        from: '2026-12-10',
        to: '2026-12-01',
      }),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
    });
  });

  it("additionne les dépenses d'une période et d'une catégorie", () => {
    const month = resolvePeriod('this_month', FIXTURE_TODAY);
    expect(expenseTotals(ds, month).total).toBe(2350 + 1800 + 6420);
    expect(expenseTotals(ds, month, 'food')).toMatchObject({
      total: 4150,
      count: 2,
    });
    expect(
      expenseTotals(ds, resolvePeriod('last_month', FIXTURE_TODAY), 'food')
        .total,
    ).toBe(3100);
  });

  it("calcule ce qui reste dans l'enveloppe de la semaine", () => {
    expect(envelopeStatus(ds)[0]).toMatchObject({
      amount: 15000,
      spent: 10570,
      left: 4430,
      percent: 70,
    });
  });

  it('compte les séances sur 30 jours', () => {
    const range = resolvePeriod('last_30_days', FIXTURE_TODAY);
    expect(activityCount(ds, 'workouts', range).count).toBe(6);
  });

  it("donne la série d'une habitude retrouvée par un nom approché", () => {
    const [habit] = habitStatus(ds, 'méditer');
    expect(habit.name).toBe('Méditation');
    expect(habit.streakCurrent).toBe(12);
    expect(habit.doneToday).toBe(true);
  });

  it('liste le programme du jour', () => {
    const plan = dayPlan(ds, FIXTURE_TODAY);
    expect(plan.tasks.map((t) => t.title)).toEqual(['Appeler le plombier']);
    expect(plan.meals[0].title).toBe('Curry de lentilles');
    expect(plan.plannedWorkout).toBeNull(); // jeudi : pas de séance prévue
  });

  it('refuse une tendance sans assez de données', () => {
    const range = resolvePeriod('last_90_days', FIXTURE_TODAY);
    expect(patterns(ds, 'reading_sessions', range).enoughData).toBe(false);
    expect(correlate(ds, 'workout', 'energy', range).enoughData).toBe(false);
  });

  it("dit que le sommeil n'est pas suivi", () => {
    expect(
      correlate(
        ds,
        'workout',
        'sleep',
        resolvePeriod('last_90_days', FIXTURE_TODAY),
      ),
    ).toEqual({
      available: false,
      reason: 'sleep_not_tracked',
    });
  });

  it("compare l'énergie avec / sans sport quand il y a assez de bilans", () => {
    const checkins = Array.from({ length: 12 }, (_, i) => ({
      id: `c${i}`,
      day: resolvePeriod('last_30_days', FIXTURE_TODAY).from.replace(
        /\d{2}$/,
        String(10 + i),
      ),
      mood: 'calm',
      energy: i < 6 ? 4 : 2,
    }));
    const workouts = checkins.slice(0, 6).map((c, i) => ({
      id: `w${i}`,
      day: c.day,
      title: 'Run',
      durationMin: 30,
    }));
    const result = correlate(
      fixtureDataset({ checkins, workouts }),
      'workout',
      'energy',
      resolvePeriod('last_90_days', FIXTURE_TODAY),
    );
    expect(result).toMatchObject({ available: true, enoughData: true });
    if (result.available) {
      expect(result.sameDay.withActivity).toBe(4);
      expect(result.sameDay.withoutActivity).toBe(2);
    }
  });
});

describe('answer', () => {
  const sources: BrainSource[] = [
    { ref: 's1', kind: 'note', title: 'Japon', day: null, href: '/dumps/d1' },
    { ref: 's2', kind: 'expense', title: 'Ramen', day: null, href: null },
  ];

  it('retire les renvois et garde les sources citées', () => {
    const text = 'Tu as noté Kyoto [s1]. Et un ramen [s1, s2].';
    expect(citedRefs(text)).toEqual(['s1', 's2']);
    expect(stripRefs(text)).toBe('Tu as noté Kyoto. Et un ramen.');
    expect(pickSources(sources, 'Kyoto [s1].').map((s) => s.ref)).toEqual([
      's1',
    ]);
  });

  it("masque un renvoi en cours d'écriture pendant le flux", () => {
    expect(displayText('Tu as noté Kyoto [s')).toBe('Tu as noté Kyoto');
  });

  it('signale un nombre absent des outils, pas ceux des outils ni les dates', () => {
    const outputs = [{ total: '41.50', count: 2, range: { days: 30 } }];
    expect(
      unknownNumbers(
        'Tu as dépensé 41,50 € en 2 fois sur 30 jours.',
        outputs,
        '',
      ),
    ).toEqual([]);
    expect(
      unknownNumbers(
        'Le jeudi 4 décembre, tu as dépensé 41,50 €.',
        outputs,
        '',
      ),
    ).toEqual([]);
    expect(unknownNumbers('Tu as dépensé 55 €.', outputs, '')).toEqual([55]);
  });
});

describe('suggestions', () => {
  it('propose selon les modules actifs et le moment', () => {
    const evening = suggestionsFor(ds, 19);
    expect(evening[0]).toEqual({ key: 'tonight' });
    expect(evening).toContainEqual({ key: 'tripPrep', trip: 'Japon' });
    expect(evening).toHaveLength(4);
  });

  it('reste utile sans module', () => {
    expect(suggestionsFor(fixtureDataset({ modules: [] }), 10)).toEqual([
      { key: 'thirtyMinutes' },
      { key: 'recentNotes' },
    ]);
  });
});

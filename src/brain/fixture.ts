import { shiftDay, type LocalDay } from '../daily/day.js';

import type { BrainDataset } from './dataset.js';

/**
 * Jeu de données fictif (tests et eval) : jeudi 3 décembre 2026, tous les modules actifs.
 * Les montants sont en centimes.
 */
export const FIXTURE_TODAY: LocalDay = '2026-12-03';

const day = (offset: number) => shiftDay(FIXTURE_TODAY, offset);

export function fixtureDataset(
  overrides: Partial<BrainDataset> = {},
): BrainDataset {
  return {
    today: FIXTURE_TODAY,
    timeZone: 'Europe/Paris',
    locale: 'fr',
    currency: 'EUR',
    modules: ['BUDGET', 'FOOD', 'TRAVEL', 'SPORT', 'READING', 'ROUTINES'],
    docs: [
      {
        id: 'n1',
        kind: 'note',
        title: 'Idées pour le Japon',
        text: 'Voir le temple Fushimi Inari à Kyoto tôt le matin. Goûter les okonomiyaki à Osaka.',
        day: day(-13),
        href: '/dumps/d1',
      },
      {
        id: 'n2',
        kind: 'note',
        title: 'Cadeau pour Léa',
        text: "Elle adore la céramique, regarder l'atelier rue des Martyrs.",
        day: day(-3),
        href: '/dumps/d2',
      },
      {
        id: 'q1',
        kind: 'quote',
        title: 'Atomic Habits',
        text: 'You do not rise to the level of your goals. You fall to the level of your systems.',
        day: day(-8),
        href: '/reading/b1',
      },
      {
        id: 't1',
        kind: 'task',
        title: 'Renouveler le passeport',
        text: '',
        day: day(2),
        href: '/',
      },
      {
        id: 'trip1',
        kind: 'trip',
        title: 'Japon',
        text: 'Tokyo, Kyoto, Osaka',
        day: day(17),
        href: '/travel/trip1',
      },
    ],
    expenses: [
      {
        id: 'e1',
        day: day(-1),
        category: 'food',
        amount: 2350,
        label: 'Pizzeria',
      },
      {
        id: 'e2',
        day: day(-2),
        category: 'food',
        amount: 1800,
        label: 'Ramen',
      },
      {
        id: 'e3',
        day: day(-2),
        category: 'groceries',
        amount: 6420,
        label: 'Courses',
      },
      {
        id: 'e4',
        day: day(-10),
        category: 'food',
        amount: 3100,
        label: 'Brunch',
      },
    ],
    envelopes: [{ period: 'WEEK', category: null, amount: 15000 }],
    workouts: [-1, -4, -7, -9, -15, -22].map((offset, i) => ({
      id: `w${i}`,
      day: day(offset),
      title: 'Course à pied',
      durationMin: 35,
    })),
    plannedSessions: [{ weekday: 5, title: 'Renforcement', durationMin: 30 }],
    readings: [-1, -2, -4, -6].map((offset, i) => ({
      id: `r${i}`,
      day: day(offset),
      hour: 7,
      book: 'Atomic Habits',
      bookId: 'b1',
      pages: 12,
    })),
    habits: [
      {
        id: 'h1',
        name: 'Méditation',
        status: 'ACTIVE',
        frequency: 'DAILY',
        timesPerWeek: null,
        weekdays: [],
        startDay: day(-40),
        pauses: [],
        checks: Array.from({ length: 12 }, (_, i) => day(-i)),
        moment: 'MORNING',
        targetMinutes: 10,
      },
    ],
    meals: [
      {
        id: 'm1',
        day: FIXTURE_TODAY,
        slot: 'DINNER',
        title: 'Curry de lentilles',
        status: 'PLANNED',
        minutes: 30,
      },
    ],
    tasks: [
      {
        id: 't1',
        title: 'Renouveler le passeport',
        status: 'TODO',
        day: day(2),
        time: null,
        doneDay: null,
      },
      {
        id: 't2',
        title: 'Appeler le plombier',
        status: 'TODO',
        day: FIXTURE_TODAY,
        time: '18:00',
        doneDay: null,
      },
    ],
    checkins: [
      { id: 'c1', day: day(-1), mood: 'productive', energy: 4 },
      { id: 'c2', day: day(-2), mood: 'tired', energy: 2 },
      { id: 'c3', day: day(-4), mood: 'calm', energy: 4 },
    ],
    books: [
      {
        id: 'b1',
        bookId: 'g1',
        title: 'Atomic Habits',
        author: 'James Clear',
        status: 'READING',
        progressPercent: 64,
        finishedDay: null,
        rating: null,
      },
      {
        id: 'b2',
        bookId: 'g2',
        title: 'Sapiens',
        author: 'Yuval Noah Harari',
        status: 'TO_READ',
        progressPercent: null,
        finishedDay: null,
        rating: null,
      },
    ],
    recommendations: [],
    trips: [
      {
        id: 'trip1',
        title: 'Japon',
        destination: 'Japon',
        status: 'PLANNED',
        startDay: day(17),
        endDay: day(31),
      },
    ],
    progress: { level: 4, xp: 320, streakDays: 12, bestStreak: 15 },
    ...overrides,
  };
}

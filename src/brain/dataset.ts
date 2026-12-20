import type { LocalDay } from '../daily/day.js';
import type { ModuleKey } from '../modules/keys.js';

/**
 * Tout ce que « Demande à ton cerveau » peut consulter, chargé en mémoire pour une question.
 * Les outils du chat calculent sur ce jeu de données (logique pure, testée et rejouée par l'eval
 * avec des données fictives) : l'IA ne voit que les résultats, jamais la base.
 */

export const DOC_KINDS = [
  'dump',
  'note',
  'quote',
  'thought',
  'task',
  'expense',
  'meal',
  'workout',
  'habit',
  'trip',
  'tripMoment',
  'booking',
  'brief',
  'checkin',
  'book',
  'reading',
  'mood',
  'gratitude',
  'sleep',
  'pet',
  'couple',
] as const;
export type DocKind = (typeof DOC_KINDS)[number];

/** Un élément consultable (et citable comme source). */
export type BrainDoc = {
  id: string;
  kind: DocKind;
  title: string;
  /** Texte cherché (en plus du titre). */
  text: string;
  day: LocalDay | null;
  href: string | null;
};

export type BrainDataset = {
  today: LocalDay;
  timeZone: string;
  locale: 'fr' | 'en';
  /** Devise principale (montants en unités mineures). */
  currency: string;
  modules: ModuleKey[];
  docs: BrainDoc[];
  expenses: {
    id: string;
    day: LocalDay;
    category: string;
    /** Signé : un remboursement est négatif. */
    amount: number;
    label: string;
  }[];
  envelopes: {
    period: 'WEEK' | 'MONTH';
    category: string | null;
    amount: number;
  }[];
  workouts: {
    id: string;
    day: LocalDay;
    title: string;
    durationMin: number | null;
  }[];
  /** Séances de sport prévues dans le programme : [jour de la semaine 1-7, titre]. */
  plannedSessions: {
    weekday: number;
    title: string;
    durationMin: number | null;
  }[];
  readings: {
    id: string;
    day: LocalDay;
    hour: number | null;
    book: string;
    bookId: string | null;
    pages: number | null;
  }[];
  habits: {
    id: string;
    name: string;
    status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
    frequency: 'DAILY' | 'WEEKLY' | 'WEEKDAYS';
    timesPerWeek: number | null;
    weekdays: number[];
    startDay: LocalDay;
    pauses: { from: LocalDay; to: LocalDay | null }[];
    checks: LocalDay[];
    moment: string | null;
    targetMinutes: number | null;
    /** Dernière suggestion d'allègement ignorée. */
    adjustDismissedDay?: LocalDay | null;
  }[];
  meals: {
    id: string;
    day: LocalDay;
    slot: string;
    title: string;
    status: string;
    minutes: number;
  }[];
  tasks: {
    id: string;
    title: string;
    status: 'TODO' | 'DONE' | 'SKIPPED';
    /** Jour prévu (null : sans date). */
    day: LocalDay | null;
    time: string | null;
    doneDay: LocalDay | null;
  }[];
  checkins: {
    id: string;
    day: LocalDay;
    mood: string;
    energy: number | null;
  }[];
  books: {
    id: string;
    bookId: string;
    title: string;
    author: string | null;
    status: 'TO_READ' | 'READING' | 'READ' | 'ABANDONED';
    progressPercent: number | null;
    finishedDay: LocalDay | null;
    rating: number | null;
  }[];
  recommendations: {
    title: string;
    author: string | null;
    reason: string;
    bookId: string;
  }[];
  trips: {
    id: string;
    title: string;
    destination: string;
    status: 'IDEA' | 'PLANNED';
    startDay: LocalDay | null;
    endDay: LocalDay | null;
  }[];
  progress: {
    level: number;
    xp: number;
    streakDays: number;
    bestStreak: number;
  } | null;
};

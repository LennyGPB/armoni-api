import type { XpSourceKey } from './rules.js';

/**
 * Badges (logique pure, testée) : des succès ponctuels, obtenus une fois pour toutes.
 * Chaque badge lit une statistique cumulée ; sa progression s'affiche quand il est encore grisé.
 */

export type BadgeStats = {
  /** Gains non annulés par source, depuis le début. */
  counts: Partial<Record<XpSourceKey, number>>;
  /** Coches d'une habitude de méditation. */
  meditation: number;
  bestStreak: number;
  questsDone: number;
  level: number;
};

export type BadgeIcon =
  | 'book'
  | 'dumbbell'
  | 'leaf'
  | 'repeat'
  | 'food'
  | 'wallet'
  | 'plane'
  | 'bolt'
  | 'star'
  | 'smile'
  | 'spark'
  | 'list'
  | 'breath'
  | 'moon'
  | 'paw'
  | 'heart';

export type BadgeTone =
  | 'accent'
  | 'read'
  | 'food'
  | 'trip'
  | 'sport'
  | 'routine'
  | 'budget'
  | 'mental'
  | 'sleep'
  | 'pets'
  | 'couple';

type BadgeDef = {
  key: string;
  icon: BadgeIcon;
  tone: BadgeTone;
  target: number;
  value: (stats: BadgeStats) => number;
};

const count = (source: XpSourceKey) => (stats: BadgeStats) =>
  stats.counts[source] ?? 0;

export const BADGES = [
  {
    key: 'firstBook',
    icon: 'book',
    tone: 'read',
    target: 1,
    value: count('BOOK_FINISHED'),
  },
  {
    key: 'tenBooks',
    icon: 'book',
    tone: 'read',
    target: 10,
    value: count('BOOK_FINISHED'),
  },
  {
    key: 'readingThirty',
    icon: 'book',
    tone: 'read',
    target: 30,
    value: count('READING'),
  },
  {
    key: 'firstWorkout',
    icon: 'dumbbell',
    tone: 'sport',
    target: 1,
    value: count('WORKOUT'),
  },
  {
    key: 'tenWorkouts',
    icon: 'dumbbell',
    tone: 'sport',
    target: 10,
    value: count('WORKOUT'),
  },
  {
    key: 'fiftyWorkouts',
    icon: 'dumbbell',
    tone: 'sport',
    target: 50,
    value: count('WORKOUT'),
  },
  {
    key: 'meditation30',
    icon: 'leaf',
    tone: 'routine',
    target: 30,
    value: (s) => s.meditation,
  },
  {
    key: 'hundredHabits',
    icon: 'repeat',
    tone: 'routine',
    target: 100,
    value: count('HABIT'),
  },
  {
    key: 'tenMeals',
    icon: 'food',
    tone: 'food',
    target: 10,
    value: count('MEAL_COOKED'),
  },
  {
    key: 'firstSavingsGoal',
    icon: 'wallet',
    tone: 'budget',
    target: 1,
    value: count('SAVINGS_GOAL'),
  },
  {
    key: 'envelopeMonth',
    icon: 'wallet',
    tone: 'budget',
    target: 4,
    value: count('ENVELOPE_WEEK'),
  },
  {
    key: 'firstTrip',
    icon: 'plane',
    tone: 'trip',
    target: 1,
    value: count('TRIP'),
  },
  {
    key: 'calm20',
    icon: 'breath',
    tone: 'mental',
    target: 20,
    value: count('MENTAL'),
  },
  {
    key: 'nights14',
    icon: 'moon',
    tone: 'sleep',
    target: 14,
    value: count('SLEEP'),
  },
  {
    key: 'petCare5',
    icon: 'paw',
    tone: 'pets',
    target: 5,
    value: count('PETS'),
  },
  {
    key: 'outings5',
    icon: 'heart',
    tone: 'couple',
    target: 5,
    value: count('COUPLE'),
  },
  {
    key: 'thirtyCheckins',
    icon: 'smile',
    tone: 'accent',
    target: 30,
    value: count('CHECKIN'),
  },
  {
    key: 'fiftyTasks',
    icon: 'list',
    tone: 'accent',
    target: 50,
    value: count('TASK_DONE'),
  },
  {
    key: 'streak7',
    icon: 'bolt',
    tone: 'accent',
    target: 7,
    value: (s) => s.bestStreak,
  },
  {
    key: 'streak30',
    icon: 'bolt',
    tone: 'accent',
    target: 30,
    value: (s) => s.bestStreak,
  },
  {
    key: 'streak100',
    icon: 'bolt',
    tone: 'accent',
    target: 100,
    value: (s) => s.bestStreak,
  },
  {
    key: 'firstQuest',
    icon: 'star',
    tone: 'accent',
    target: 1,
    value: (s) => s.questsDone,
  },
  {
    key: 'tenQuests',
    icon: 'star',
    tone: 'accent',
    target: 10,
    value: (s) => s.questsDone,
  },
  {
    key: 'level10',
    icon: 'spark',
    tone: 'accent',
    target: 10,
    value: (s) => s.level,
  },
  {
    key: 'level25',
    icon: 'spark',
    tone: 'accent',
    target: 25,
    value: (s) => s.level,
  },
] as const satisfies readonly BadgeDef[];

export type BadgeKey = (typeof BADGES)[number]['key'];

export function isBadgeKey(value: string): value is BadgeKey {
  return BADGES.some((badge) => badge.key === value);
}

export type BadgeProgress = {
  key: BadgeKey;
  value: number;
  target: number;
  earned: boolean;
};

export function badgeProgress(stats: BadgeStats): BadgeProgress[] {
  return BADGES.map((badge) => {
    const value = (badge.value as (s: BadgeStats) => number)(stats);
    return {
      key: badge.key,
      value: Math.min(value, badge.target),
      target: badge.target,
      earned: value >= badge.target,
    };
  });
}

/** Mots qui désignent une habitude de méditation. */
export const MEDITATION_WORDS = [
  'médit',
  'medit',
  'respiration',
  'breath',
  'pleine conscience',
  'mindful',
];

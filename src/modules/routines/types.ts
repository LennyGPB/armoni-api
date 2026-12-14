/** Miroirs (client) des enums Prisma du module Routines. */
export const HABIT_FREQUENCIES = ['DAILY', 'WEEKLY', 'WEEKDAYS'] as const;
export type HabitFrequencyKey = (typeof HABIT_FREQUENCIES)[number];

export const HABIT_MOMENTS = ['MORNING', 'AFTERNOON', 'EVENING'] as const;
export type HabitMomentKey = (typeof HABIT_MOMENTS)[number];

export const HABIT_STATUSES = ['ACTIVE', 'PAUSED', 'ARCHIVED'] as const;
export type HabitStatusKey = (typeof HABIT_STATUSES)[number];

/** 1 = lundi … 7 = dimanche. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Durées proposées à la création (minutes). */
export const DURATIONS = [5, 10, 15, 20, 30, 45, 60] as const;

/** Jokers par mois et par habitude. */
export const JOKERS_PER_MONTH = 2;

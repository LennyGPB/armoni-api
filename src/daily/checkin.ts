import type { ModuleKey } from '../modules/keys.js';

/** Puces « Ta journée en un mot ? » (clés ; libellés dans l'i18n). */
export const MOODS = [
  'productive',
  'calm',
  'busy',
  'tiring',
  'great',
  'meh',
] as const;
export type MoodKey = (typeof MOODS)[number];

export const READING_ANSWERS = ['no', 'little', 'yes'] as const;
export type ReadingAnswer = (typeof READING_ANSWERS)[number];

export const TASK_OUTCOMES = ['done', 'postpone', 'skip'] as const;
export type TaskOutcome = (typeof TASK_OUTCOMES)[number];

export type CheckinTask = { id: string; title: string; time: string | null };
export type CheckinHabit = { id: string; name: string };

export const HABIT_OUTCOMES = ['done', 'not_today'] as const;
export type HabitOutcome = (typeof HABIT_OUTCOMES)[number];

export type CheckinStep =
  | { kind: 'mood' }
  | { kind: 'energy' }
  | { kind: 'reading'; book: { id: string; title: string } }
  | { kind: 'habits'; habits: CheckinHabit[] }
  | { kind: 'workout'; session: { id: string; title: string } }
  | { kind: 'expenses' }
  | { kind: 'meal'; meal: { id: string; title: string } }
  | { kind: 'tasks'; tasks: CheckinTask[] }
  | { kind: 'more' };

/**
 * Étapes du check-in, sans IA : humeur, énergie, une question par module actif qui a des données
 * du jour (Lecture : un livre en cours ; Routines : les habitudes pas encore cochées), les tâches
 * du jour restées à faire, puis « Autre chose ? ».
 */
export function buildCheckinSteps(input: {
  modules: readonly ModuleKey[];
  currentBook: { id: string; title: string } | null;
  todoTasks: CheckinTask[];
  /** Habitudes prévues aujourd'hui et pas encore cochées (module Routines). */
  pendingHabits?: CheckinHabit[];
  /** Repas prévu ce soir, pas encore renseigné (module Alimentation). */
  pendingMeal?: { id: string; title: string } | null;
  /** Séance de sport prévue aujourd'hui et pas encore faite (module Sport). */
  pendingWorkout?: { id: string; title: string } | null;
}): CheckinStep[] {
  const steps: CheckinStep[] = [{ kind: 'mood' }, { kind: 'energy' }];
  if (input.modules.includes('READING') && input.currentBook)
    steps.push({ kind: 'reading', book: input.currentBook });
  if (input.modules.includes('FOOD') && input.pendingMeal)
    steps.push({ kind: 'meal', meal: input.pendingMeal });
  if (input.modules.includes('SPORT') && input.pendingWorkout)
    steps.push({ kind: 'workout', session: input.pendingWorkout });
  if (
    input.modules.includes('ROUTINES') &&
    input.pendingHabits &&
    input.pendingHabits.length > 0
  )
    steps.push({ kind: 'habits', habits: input.pendingHabits });
  if (input.todoTasks.length > 0)
    steps.push({ kind: 'tasks', tasks: input.todoTasks });
  if (input.modules.includes('BUDGET')) steps.push({ kind: 'expenses' });
  steps.push({ kind: 'more' });
  return steps;
}

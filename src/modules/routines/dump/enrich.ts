import type { ProposedAction } from '../../../dump/schemas.js';
import { prisma } from '../../../prisma/client.js';

import type { ModuleContext } from '../../types.js';
import { isReadingHabit, matchHabit } from '../match.js';

type CheckAction = Extract<ProposedAction, { tool: 'checkHabit' }>;

/**
 * À l'analyse d'un dump :
 * - chaque coche retrouve son habitude (nom approximatif) ; plusieurs possibles → à choisir ;
 *   aucune → proposée à la création ;
 * - une lecture enregistrée (« j'ai lu 20 pages de Dune ») coche aussi l'habitude de lecture,
 *   si l'utilisateur en a une et ne l'a pas déjà cochée dans ce dump.
 */
export async function enrichRoutinesActions(
  ctx: ModuleContext,
  actions: ProposedAction[],
): Promise<ProposedAction[]> {
  const relevant = actions.some(
    (action) => action.tool === 'checkHabit' || action.tool === 'logReading',
  );
  if (!relevant) return actions;

  const habits = await prisma.habit.findMany({
    where: { userId: ctx.userId, status: 'ACTIVE' },
    select: { id: true, name: true },
  });
  const readingHabit =
    habits.find((habit) => isReadingHabit(habit.name)) ?? null;

  const result: ProposedAction[] = [];
  const checked = new Set<string>();
  for (const action of actions) {
    if (action.tool !== 'checkHabit') {
      result.push(action);
      continue;
    }
    const match = matchHabit(action.args.habit, habits);
    const args: CheckAction['args'] =
      match.kind === 'one'
        ? {
            ...action.args,
            habit: match.habit.name,
            habitId: match.habit.id,
            candidates: [],
            create: false,
          }
        : match.kind === 'ambiguous'
          ? {
              ...action.args,
              habitId: null,
              candidates: match.candidates,
              create: false,
            }
          : { ...action.args, habitId: null, candidates: [], create: true };
    if (args.habitId) checked.add(`${args.habitId}:${args.date}`);
    result.push({ ...action, args });
  }

  if (!readingHabit) return result;
  const withReading: ProposedAction[] = [];
  for (const action of result) {
    withReading.push(action);
    if (action.tool !== 'logReading') continue;
    if (
      !['pages_read', 'at_page', 'percent', 'session'].includes(
        action.args.event,
      )
    )
      continue;
    const key = `${readingHabit.id}:${action.args.date}`;
    if (checked.has(key)) continue;
    checked.add(key);
    withReading.push({
      id: `${action.id}-habit`,
      tool: 'checkHabit',
      module: 'ROUTINES',
      summary: '',
      args: {
        habit: readingHabit.name,
        date: action.args.date,
        habitId: readingHabit.id,
        candidates: [],
        create: false,
      },
    });
  }
  return withReading;
}

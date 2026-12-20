import * as brain from '../actions/brain.js';
import * as brainSearch from '../actions/brain-search.js';
import * as modules from '../actions/modules.js';
import * as profile from '../actions/profile.js';
import * as progress from '../actions/progress.js';
import * as review from '../actions/review.js';
import * as tasks from '../actions/tasks.js';
import * as budget from '../modules/budget/actions.js';
import * as couple from '../modules/couple/actions.js';
import * as mental from '../modules/mental/actions.js';
import * as pets from '../modules/pets/actions.js';
import * as sleep from '../modules/sleep/actions.js';
import * as food from '../modules/food/actions.js';
import * as reading from '../modules/reading/actions.js';
import * as readingSearch from '../modules/reading/search-action.js';
import * as routines from '../modules/routines/actions.js';
import * as sport from '../modules/sport/actions.js';
import * as travel from '../modules/travel/actions.js';

type Action = (...args: unknown[]) => Promise<unknown>;

/**
 * Server actions de fluid-web exposées à l'app (POST /rpc/:namespace/:action).
 * Chaque action valide elle-même ses arguments (Zod) et lit l'utilisateur via `auth()`.
 */
export const RPC_ACTIONS: Record<
  string,
  Record<string, Action>
> = Object.fromEntries(
  Object.entries({
    brain,
    brainSearch,
    modules,
    profile,
    progress,
    review,
    tasks,
    budget,
    food,
    reading: { ...reading, ...readingSearch },
    routines,
    sport,
    travel,
    mental,
    sleep,
    pets,
    couple,
  }).map(([namespace, exports]) => [
    namespace,
    Object.fromEntries(
      Object.entries(exports).filter(
        (entry): entry is [string, Action] => typeof entry[1] === 'function',
      ),
    ),
  ]),
);

/** Actions qui appellent l'IA : plafond plus strict. */
export const AI_ACTIONS = new Set([
  'couple.suggestOutingsAction',
  'food.generatePlanAction',
  'food.swapMeal',
  'food.tonightIdeasAction',
  'reading.refreshRecommendations',
  'reading.ensureRecommendations',
  'routines.suggestHabitIdeas',
  'sport.generatePlanAction',
  'travel.findDestinations',
  'travel.chooseDestination',
  'travel.itineraryAction',
  'travel.preparationAction',
  'travel.journalAction',
  'travel.freeTimeAction',
]);

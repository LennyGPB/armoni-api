import type { ModuleAction } from '../dump/schemas.js';
import { readingBriefSection } from './reading/brief.js';
import { routinesBriefSection } from './routines/brief.js';
import { sportBriefSection } from './sport/brief.js';
import { budgetBriefSection } from './budget/brief.js';
import { foodBriefSection } from './food/brief.js';
import { travelBriefSection } from './travel/brief.js';
import { enrichBudgetActions } from './budget/dump/enrich.js';
import { budgetDumpTools } from './budget/dump/execute.js';
import { foodDumpTools } from './food/dump/execute.js';
import type { ModuleKey } from './keys.js';
import { enrichReadingActions } from './reading/dump/enrich.js';
import { readingDumpTools } from './reading/dump/execute.js';
import { enrichRoutinesActions } from './routines/dump/enrich.js';
import { routinesDumpTools } from './routines/dump/execute.js';
import { enrichSportActions } from './sport/dump/enrich.js';
import { sportDumpTools } from './sport/dump/execute.js';
import { enrichTravelActions } from './travel/dump/enrich.js';
import { travelDumpTools } from './travel/dump/execute.js';
import type { ModuleDumpTool, ModuleServerDefinition } from './types.js';

/**
 * Registre SERVEUR des modules (miroir de fluid-web/src/modules/registry.server.ts) :
 * Dump (exécution des outils, enrichissement) et section du brief du matin.
 */
export const MODULE_SERVER: Partial<Record<ModuleKey, ModuleServerDefinition>> =
  {
    READING: {
      key: 'READING',
      dumpTools: readingDumpTools,
      enrichDump: enrichReadingActions,
      briefSection: readingBriefSection,
    },
    ROUTINES: {
      key: 'ROUTINES',
      dumpTools: routinesDumpTools,
      enrichDump: enrichRoutinesActions,
      briefSection: routinesBriefSection,
    },
    SPORT: {
      key: 'SPORT',
      dumpTools: sportDumpTools,
      enrichDump: enrichSportActions,
      briefSection: sportBriefSection,
    },
    BUDGET: {
      key: 'BUDGET',
      dumpTools: budgetDumpTools,
      enrichDump: enrichBudgetActions,
      briefSection: budgetBriefSection,
    },
    FOOD: {
      key: 'FOOD',
      dumpTools: foodDumpTools,
      briefSection: foodBriefSection,
    },
    TRAVEL: {
      key: 'TRAVEL',
      dumpTools: travelDumpTools,
      enrichDump: enrichTravelActions,
      briefSection: travelBriefSection,
    },
  };

/** Exécution d'un outil de module, trouvée dans le registre. */
export function moduleToolFor<A extends ModuleAction>(
  action: A,
): ModuleDumpTool<A> | null {
  for (const definition of Object.values(MODULE_SERVER)) {
    const tool = definition?.dumpTools?.[action.tool];
    if (tool) return tool as unknown as ModuleDumpTool<A>;
  }
  return null;
}

import { localTodayString, resolveDateRef, type DateRef } from './dates.js';
import {
  DEFAULT_CURRENCY,
  isToolName,
  type ToolName,
  MAX_ACTIONS,
  proposedActionSchema,
  type ProposedAction,
  type ProposedActionInput,
} from './schemas.js';
import { normalizeReadingCall } from '../modules/reading/dump/definitions.js';
import { normalizeRoutinesCall } from '../modules/routines/dump/definitions.js';
import { normalizeSportCall } from '../modules/sport/dump/definitions.js';
import { normalizeBudgetCall } from '../modules/budget/dump/definitions.js';
import { normalizeFoodCall } from '../modules/food/dump/definitions.js';
import { normalizeTravelCall } from '../modules/travel/dump/definitions.js';
import { normalizeMentalCall } from '../modules/mental/dump/definitions.js';
import { normalizeSleepCall } from '../modules/sleep/dump/definitions.js';
import { normalizePetsCall } from '../modules/pets/dump/definitions.js';
import { normalizeCoupleCall } from '../modules/couple/dump/definitions.js';

import { summarizeAction, type SummaryTranslate } from './summary.js';
import { dumpToolInputSchemas } from './tools.js';

/**
 * Normalisation : appels d'outils bruts de l'IA → actions proposées validées.
 * 1. revalidation Zod de l'entrée de l'outil (on ne fait jamais confiance à la sortie du modèle) ;
 * 2. résolution des dates, valeurs par défaut, nettoyage des champs hors bornes (→ null) ;
 * 3. validation finale avec le schéma partagé, puis résumé lisible.
 * Une action invalide est écartée (et comptée), jamais « réparée » en inventant une valeur.
 */

export type RawToolCall = { toolName: string; input: unknown };

export type NormalizeContext = {
  now: Date;
  timeZone: string;
  locale: string;
  t: SummaryTranslate;
  /** Outils autorisés (modules actifs) : tout autre appel est écarté. Tous si absent. */
  allowedTools?: ReadonlySet<ToolName>;
  /** Devise quand l'utilisateur n'en précise pas (module Budget). */
  defaultCurrency?: string;
};

export type NormalizeResult = {
  actions: ProposedAction[];
  /** Appels écartés (outil inconnu, entrée invalide). */
  dropped: number;
};

function cleanTags(tags: string[] | null | undefined): string[] {
  const unique = new Set(
    (tags ?? [])
      .map((tag) => tag.trim().replace(/^#/, '').toLowerCase().slice(0, 40))
      .filter(Boolean),
  );
  return [...unique].slice(0, 10);
}

/** Convertit un appel d'outil brut en action candidate (avant validation finale). */
function toCandidate(
  call: RawToolCall,
  id: string,
  ctx: NormalizeContext,
): ProposedActionInput | null {
  if (!isToolName(call.toolName)) return null;
  if (ctx.allowedTools && !ctx.allowedTools.has(call.toolName)) return null;
  const { now, timeZone } = ctx;
  const future = (when: DateRef | null | undefined) =>
    resolveDateRef(when, { now, timeZone, direction: 'future' });
  // Journaux (choses faites) : sans date, c'est aujourd'hui.
  const pastDate = (when: DateRef | null | undefined) =>
    resolveDateRef(when, { now, timeZone, direction: 'past' })?.date ??
    localTodayString(now, timeZone);
  const base = { id, summary: '' };

  switch (call.toolName) {
    case 'createTask': {
      const parsed = dumpToolInputSchemas.createTask.safeParse(call.input);
      if (!parsed.success) return null;
      const when = future(parsed.data.when);
      return {
        ...base,
        tool: 'createTask',
        args: {
          title: parsed.data.title,
          date: when?.date ?? null,
          time: when?.time ?? null,
          priority: parsed.data.priority ?? null,
        },
      };
    }
    case 'createNote': {
      const parsed = dumpToolInputSchemas.createNote.safeParse(call.input);
      if (!parsed.success) return null;
      return {
        ...base,
        tool: 'createNote',
        args: {
          content: parsed.data.content,
          tags: cleanTags(parsed.data.tags),
        },
      };
    }
    case 'logExpense':
    case 'addSavings': {
      // Module Budget : normalisation dans src/modules/budget/dump/definitions.ts.
      const normalized = normalizeBudgetCall(call.toolName, call.input, {
        now,
        timeZone,
        defaultCurrency: ctx.defaultCurrency ?? DEFAULT_CURRENCY,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'addShoppingItem':
    case 'updateFoodProfile':
    case 'saveRecipe': {
      // Module Alimentation : normalisation dans src/modules/food/dump/definitions.ts.
      const normalized = normalizeFoodCall(call.toolName, call.input);
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'logReading':
    case 'saveBookNote':
    case 'addBookToList': {
      // Module Lecture : normalisation dans src/modules/reading/dump/definitions.ts.
      const normalized = normalizeReadingCall(call.toolName, call.input, {
        now,
        timeZone,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'logWorkout':
    case 'updateSportProfile': {
      // Module Sport : normalisation dans src/modules/sport/dump/definitions.ts.
      const normalized = normalizeSportCall(call.toolName, call.input, {
        now,
        timeZone,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'logMeal': {
      const parsed = dumpToolInputSchemas.logMeal.safeParse(call.input);
      if (!parsed.success) return null;
      return {
        ...base,
        tool: 'logMeal',
        args: {
          description: parsed.data.description,
          meal: parsed.data.meal ?? null,
          date: pastDate(parsed.data.when),
        },
      };
    }
    case 'checkHabit':
    case 'createHabit': {
      // Module Routines : normalisation dans src/modules/routines/dump/definitions.ts.
      const normalized = normalizeRoutinesCall(call.toolName, call.input, {
        now,
        timeZone,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'saveTripIdea':
    case 'addBooking':
    case 'addTripMoment': {
      // Module Voyage : normalisation dans src/modules/travel/dump/definitions.ts.
      const normalized = normalizeTravelCall(call.toolName, call.input, {
        now,
        timeZone,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'logMood':
    case 'addGratitude': {
      const normalized = normalizeMentalCall(call.toolName, call.input);
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'logSleep': {
      const normalized = normalizeSleepCall(call.toolName, call.input, {
        now,
        timeZone,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'addPetCare':
    case 'logPetWeight': {
      const normalized = normalizePetsCall(call.toolName, call.input, {
        now,
        timeZone,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'saveCoupleWish':
    case 'addImportantDate': {
      const normalized = normalizeCoupleCall(call.toolName, call.input, {
        now,
        timeZone,
      });
      return normalized
        ? ({
            ...base,
            tool: normalized.tool,
            args: normalized.args,
          } as ProposedActionInput)
        : null;
    }
    case 'suggestProfileUpdate': {
      const parsed = dumpToolInputSchemas.suggestProfileUpdate.safeParse(
        call.input,
      );
      if (!parsed.success) return null;
      const { field } = parsed.data;
      const value = parsed.data.value.trim();
      return {
        ...base,
        tool: 'suggestProfileUpdate',
        args: {
          field,
          // Clés techniques en minuscules ("early"), textes libres tels quels.
          value: field === 'chronotype' ? value.toLowerCase() : value,
          reason: parsed.data.reason,
          suggestionId: null,
        },
      };
    }
  }
}

export function normalizeToolCalls(
  calls: RawToolCall[],
  ctx: NormalizeContext,
): NormalizeResult {
  const actions: ProposedAction[] = [];
  let dropped = 0;

  for (const [index, call] of calls.entries()) {
    if (actions.length >= MAX_ACTIONS) {
      dropped += 1;
      continue;
    }
    const candidate = toCandidate(call, `a${index + 1}`, ctx);
    const parsed = candidate ? proposedActionSchema.safeParse(candidate) : null;
    if (!parsed?.success) {
      dropped += 1;
      continue;
    }
    actions.push({
      ...parsed.data,
      summary: summarizeAction(parsed.data, ctx.t, ctx.locale),
    });
  }

  return { actions, dropped };
}

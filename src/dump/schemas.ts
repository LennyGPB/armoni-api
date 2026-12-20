import { z } from 'zod';

import { CHRONOTYPES, DAILY_TIMES, isKnownOption } from '../profile/options.js';
import {
  READING_TOOL_NAMES,
  readingArgsSchemas,
} from '../modules/reading/dump/definitions.js';
import {
  ROUTINES_TOOL_NAMES,
  routinesArgsSchemas,
} from '../modules/routines/dump/definitions.js';
import {
  SPORT_TOOL_NAMES,
  sportArgsSchemas,
} from '../modules/sport/dump/definitions.js';
import {
  BUDGET_TOOL_NAMES,
  budgetArgsSchemas,
} from '../modules/budget/dump/definitions.js';
import { BUDGET_CATEGORIES } from '../modules/budget/types.js';
import {
  FOOD_TOOL_NAMES,
  foodArgsSchemas,
} from '../modules/food/dump/definitions.js';
import {
  TRAVEL_TOOL_NAMES,
  travelArgsSchemas,
} from '../modules/travel/dump/definitions.js';
import {
  MENTAL_TOOL_NAMES,
  mentalArgsSchemas,
} from '../modules/mental/dump/definitions.js';
import {
  SLEEP_TOOL_NAMES,
  sleepArgsSchemas,
} from '../modules/sleep/dump/definitions.js';
import {
  PETS_TOOL_NAMES,
  petsArgsSchemas,
} from '../modules/pets/dump/definitions.js';
import {
  COUPLE_TOOL_NAMES,
  coupleArgsSchemas,
} from '../modules/couple/dump/definitions.js';
import type { ModuleKey } from '../modules/keys.js';

import { isValidLocalDate, LOCAL_TIME_RE } from './dates.js';

/**
 * Format NORMALISÉ des actions proposées : dates résolues, valeurs par défaut appliquées.
 * C'est ce que voit et modifie l'utilisateur, et ce que `confirmDump` revalide.
 * Partagé client / serveur : aucune dépendance serveur ici.
 */

export const TOOL_NAMES = [
  'createTask',
  'createNote',
  'logExpense',
  'addSavings',
  'addShoppingItem',
  'updateFoodProfile',
  'saveRecipe',
  'logReading',
  'saveBookNote',
  'addBookToList',
  'logWorkout',
  'updateSportProfile',
  'logMeal',
  'checkHabit',
  'createHabit',
  'saveTripIdea',
  'addBooking',
  'addTripMoment',
  'logMood',
  'addGratitude',
  'logSleep',
  'addPetCare',
  'logPetWeight',
  'saveCoupleWish',
  'addImportantDate',
  'suggestProfileUpdate',
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

/** Outils toujours disponibles, quels que soient les modules actifs. */
export const CORE_TOOLS = [
  'createTask',
  'createNote',
  'suggestProfileUpdate',
] as const satisfies readonly ToolName[];

export { MODULE_KEYS, type ModuleKey } from '../modules/keys.js';

export type ItemTypeKey =
  | 'TASK'
  | 'NOTE'
  | 'EXPENSE'
  | 'SHOPPING_ITEM'
  | 'READING_LOG'
  | 'WORKOUT_LOG'
  | 'MEAL'
  | 'HABIT_CHECK'
  | 'TRIP_IDEA';

/**
 * Chaque outil produit un type d'item, rangé dans un module (ou aucun : « Général »).
 * `suggestProfileUpdate` ne crée pas d'item : il propose une mise à jour du profil.
 */
export const TOOL_META: Record<
  ToolName,
  { itemType: ItemTypeKey | null; module: ModuleKey | null }
> = {
  createTask: { itemType: 'TASK', module: null },
  createNote: { itemType: 'NOTE', module: null },
  logExpense: { itemType: null, module: 'BUDGET' },
  addSavings: { itemType: null, module: 'BUDGET' },
  addShoppingItem: { itemType: null, module: 'FOOD' },
  updateFoodProfile: { itemType: null, module: 'FOOD' },
  saveRecipe: { itemType: null, module: 'FOOD' },
  logReading: { itemType: 'READING_LOG', module: 'READING' },
  saveBookNote: { itemType: null, module: 'READING' },
  addBookToList: { itemType: null, module: 'READING' },
  logWorkout: { itemType: null, module: 'SPORT' },
  updateSportProfile: { itemType: null, module: 'SPORT' },
  logMeal: { itemType: 'MEAL', module: 'FOOD' },
  checkHabit: { itemType: null, module: 'ROUTINES' },
  createHabit: { itemType: null, module: 'ROUTINES' },
  saveTripIdea: { itemType: null, module: 'TRAVEL' },
  addBooking: { itemType: null, module: 'TRAVEL' },
  addTripMoment: { itemType: null, module: 'TRAVEL' },
  logMood: { itemType: null, module: 'MENTAL' },
  addGratitude: { itemType: null, module: 'MENTAL' },
  logSleep: { itemType: null, module: 'SLEEP' },
  addPetCare: { itemType: null, module: 'PETS' },
  logPetWeight: { itemType: null, module: 'PETS' },
  saveCoupleWish: { itemType: null, module: 'COUPLE' },
  addImportantDate: { itemType: null, module: 'COUPLE' },
  suggestProfileUpdate: { itemType: null, module: null },
};

/** Champs du profil que l'IA peut proposer de mettre à jour (le ton et les modules restent manuels). */
export const PROFILE_FIELDS = [
  'identity',
  'aspirations',
  'interests',
  'chronotype',
  'dailyTime',
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

/** Catégories de dépenses : celles du module Budget. */
export const EXPENSE_CATEGORIES = BUDGET_CATEGORIES;
export const PRIORITIES = ['low', 'medium', 'high'] as const;
export const MEAL_MOMENTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;

export const DEFAULT_CURRENCY = 'EUR';
export const MAX_INPUT_LENGTH = 2000;
export const MAX_ACTIONS = 25;

// ─── Champs ──────────────────────────────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max);

export const localDateSchema = z
  .string()
  .refine(isValidLocalDate, { message: 'invalid_date' });
export const localTimeSchema = z
  .string()
  .regex(LOCAL_TIME_RE, { message: 'invalid_time' });
export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, { message: 'invalid_currency' });

// ─── Arguments par outil ─────────────────────────────────────

export const actionArgsSchemas = {
  createTask: z.object({
    title: text(200),
    date: localDateSchema.nullable(),
    time: localTimeSchema.nullable(),
    priority: z.enum(PRIORITIES).nullable(),
  }),
  createNote: z.object({
    content: text(2000),
    tags: z.array(text(40)).max(10),
  }),
  // Module Budget : définitions dans src/modules/budget/dump.
  logExpense: budgetArgsSchemas.logExpense,
  addSavings: budgetArgsSchemas.addSavings,
  // Module Alimentation : définitions dans src/modules/food/dump.
  addShoppingItem: foodArgsSchemas.addShoppingItem,
  updateFoodProfile: foodArgsSchemas.updateFoodProfile,
  saveRecipe: foodArgsSchemas.saveRecipe,
  // Module Lecture : définitions dans src/modules/reading/dump.
  logReading: readingArgsSchemas.logReading,
  saveBookNote: readingArgsSchemas.saveBookNote,
  addBookToList: readingArgsSchemas.addBookToList,
  // Module Sport : définitions dans src/modules/sport/dump.
  logWorkout: sportArgsSchemas.logWorkout,
  updateSportProfile: sportArgsSchemas.updateSportProfile,
  logMeal: z.object({
    description: text(300),
    meal: z.enum(MEAL_MOMENTS).nullable(),
    date: localDateSchema,
  }),
  // Module Routines : définitions dans src/modules/routines/dump.
  checkHabit: routinesArgsSchemas.checkHabit,
  createHabit: routinesArgsSchemas.createHabit,
  // Module Voyage : définitions dans src/modules/travel/dump.
  saveTripIdea: travelArgsSchemas.saveTripIdea,
  addBooking: travelArgsSchemas.addBooking,
  addTripMoment: travelArgsSchemas.addTripMoment,
  // Mental, Sommeil, Animaux, Couple : définitions dans src/modules/<module>/dump.
  logMood: mentalArgsSchemas.logMood,
  addGratitude: mentalArgsSchemas.addGratitude,
  logSleep: sleepArgsSchemas.logSleep,
  addPetCare: petsArgsSchemas.addPetCare,
  logPetWeight: petsArgsSchemas.logPetWeight,
  saveCoupleWish: coupleArgsSchemas.saveCoupleWish,
  addImportantDate: coupleArgsSchemas.addImportantDate,
  suggestProfileUpdate: z
    .object({
      field: z.enum(PROFILE_FIELDS),
      value: text(200),
      reason: text(300),
      /** Identifiant de la `ProfileSuggestion` créée par le serveur (null avant enregistrement). */
      suggestionId: z.string().min(1).max(64).nullable(),
    })
    .superRefine((args, ctx) => {
      const allowed =
        args.field === 'chronotype'
          ? isKnownOption(CHRONOTYPES, args.value)
          : args.field === 'dailyTime'
            ? isKnownOption(DAILY_TIMES, args.value)
            : args.value.length <= (args.field === 'identity' ? 200 : 60);
      if (!allowed)
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: 'invalid_value',
        });
    }),
} satisfies Record<ToolName, z.ZodType>;

export type ActionArgs<T extends ToolName = ToolName> = z.output<
  (typeof actionArgsSchemas)[T]
>;

const actionBase = {
  id: z.string().min(1).max(64),
  summary: z.string().max(400),
};

/** Une action proposée, discriminée par `tool`. Le module est déduit de l'outil, jamais du client. */
export const proposedActionSchema = z
  .discriminatedUnion('tool', [
    z.object({
      ...actionBase,
      tool: z.literal('createTask'),
      args: actionArgsSchemas.createTask,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('createNote'),
      args: actionArgsSchemas.createNote,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('logExpense'),
      args: actionArgsSchemas.logExpense,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addSavings'),
      args: actionArgsSchemas.addSavings,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addShoppingItem'),
      args: actionArgsSchemas.addShoppingItem,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('updateFoodProfile'),
      args: actionArgsSchemas.updateFoodProfile,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('saveRecipe'),
      args: actionArgsSchemas.saveRecipe,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('logReading'),
      args: actionArgsSchemas.logReading,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('saveBookNote'),
      args: actionArgsSchemas.saveBookNote,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addBookToList'),
      args: actionArgsSchemas.addBookToList,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('logWorkout'),
      args: actionArgsSchemas.logWorkout,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('updateSportProfile'),
      args: actionArgsSchemas.updateSportProfile,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('logMeal'),
      args: actionArgsSchemas.logMeal,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('checkHabit'),
      args: actionArgsSchemas.checkHabit,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('createHabit'),
      args: actionArgsSchemas.createHabit,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('saveTripIdea'),
      args: actionArgsSchemas.saveTripIdea,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addBooking'),
      args: actionArgsSchemas.addBooking,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addTripMoment'),
      args: actionArgsSchemas.addTripMoment,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('logMood'),
      args: actionArgsSchemas.logMood,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addGratitude'),
      args: actionArgsSchemas.addGratitude,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('logSleep'),
      args: actionArgsSchemas.logSleep,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addPetCare'),
      args: actionArgsSchemas.addPetCare,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('logPetWeight'),
      args: actionArgsSchemas.logPetWeight,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('saveCoupleWish'),
      args: actionArgsSchemas.saveCoupleWish,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('addImportantDate'),
      args: actionArgsSchemas.addImportantDate,
    }),
    z.object({
      ...actionBase,
      tool: z.literal('suggestProfileUpdate'),
      args: actionArgsSchemas.suggestProfileUpdate,
    }),
  ])
  .transform((action) => ({
    ...action,
    module: TOOL_META[action.tool].module,
  }));

export type ProposedAction = z.output<typeof proposedActionSchema>;
export type ProposedActionInput = z.input<typeof proposedActionSchema>;

export const proposedActionsSchema = z
  .array(proposedActionSchema)
  .max(MAX_ACTIONS);

/** Outils dont l'exécution appartient à un module (src/modules/<module>/dump/execute.ts). */
export const MODULE_TOOL_NAMES: readonly ToolName[] = [
  ...READING_TOOL_NAMES,
  ...ROUTINES_TOOL_NAMES,
  ...SPORT_TOOL_NAMES,
  ...BUDGET_TOOL_NAMES,
  ...FOOD_TOOL_NAMES,
  ...TRAVEL_TOOL_NAMES,
  ...MENTAL_TOOL_NAMES,
  ...SLEEP_TOOL_NAMES,
  ...PETS_TOOL_NAMES,
  ...COUPLE_TOOL_NAMES,
];
export type ModuleToolName =
  | (typeof READING_TOOL_NAMES)[number]
  | (typeof ROUTINES_TOOL_NAMES)[number]
  | (typeof SPORT_TOOL_NAMES)[number]
  | (typeof BUDGET_TOOL_NAMES)[number]
  | (typeof FOOD_TOOL_NAMES)[number]
  | (typeof TRAVEL_TOOL_NAMES)[number]
  | (typeof MENTAL_TOOL_NAMES)[number]
  | (typeof SLEEP_TOOL_NAMES)[number]
  | (typeof PETS_TOOL_NAMES)[number]
  | (typeof COUPLE_TOOL_NAMES)[number];
export type ModuleAction = Extract<ProposedAction, { tool: ModuleToolName }>;

/** Actions converties en `Item` par le cœur du dump. */
export type ItemAction = Exclude<
  ProposedAction,
  { tool: 'suggestProfileUpdate' | ModuleToolName }
>;

export function isModuleAction(action: ProposedAction): action is ModuleAction {
  return MODULE_TOOL_NAMES.includes(action.tool);
}
export type SuggestionAction = Extract<
  ProposedAction,
  { tool: 'suggestProfileUpdate' }
>;

export function isSuggestionAction(
  action: ProposedAction,
): action is SuggestionAction {
  return action.tool === 'suggestProfileUpdate';
}

/** Outils autorisés pour un utilisateur : les outils de base + ceux de ses modules actifs. */
export function allowedTools(
  enabledModules: readonly ModuleKey[],
): Set<ToolName> {
  return new Set(
    TOOL_NAMES.filter((tool) => {
      const moduleKey = TOOL_META[tool].module;
      return moduleKey === null || enabledModules.includes(moduleKey);
    }),
  );
}

export function isToolName(value: unknown): value is ToolName {
  return (
    typeof value === 'string' &&
    (TOOL_NAMES as readonly string[]).includes(value)
  );
}

import { tool, type ToolSet } from 'ai';
import { z } from 'zod';

import {
  READING_TOOL_DESCRIPTIONS,
  readingToolInputSchemas,
} from '../modules/reading/dump/definitions.js';
import {
  ROUTINES_TOOL_DESCRIPTIONS,
  routinesToolInputSchemas,
} from '../modules/routines/dump/definitions.js';
import {
  SPORT_TOOL_DESCRIPTIONS,
  sportToolInputSchemas,
} from '../modules/sport/dump/definitions.js';
import {
  BUDGET_TOOL_DESCRIPTIONS,
  budgetToolInputSchemas,
} from '../modules/budget/dump/definitions.js';
import {
  FOOD_TOOL_DESCRIPTIONS,
  foodToolInputSchemas,
} from '../modules/food/dump/definitions.js';
import {
  TRAVEL_TOOL_DESCRIPTIONS,
  travelToolInputSchemas,
} from '../modules/travel/dump/definitions.js';

import {
  MENTAL_TOOL_DESCRIPTIONS,
  mentalToolInputSchemas,
} from '../modules/mental/dump/definitions.js';
import {
  SLEEP_TOOL_DESCRIPTIONS,
  sleepToolInputSchemas,
} from '../modules/sleep/dump/definitions.js';
import {
  PETS_TOOL_DESCRIPTIONS,
  petsToolInputSchemas,
} from '../modules/pets/dump/definitions.js';
import {
  COUPLE_TOOL_DESCRIPTIONS,
  coupleToolInputSchemas,
} from '../modules/couple/dump/definitions.js';

import { MODULE_KEYS } from '../modules/keys.js';

import { dateRefSchema } from './dates.js';
import {
  MEAL_MOMENTS,
  PRIORITIES,
  PROFILE_FIELDS,
  TOOL_NAMES,
  type ToolName,
} from './schemas.js';

/**
 * Schémas vus par l'IA. Aucun outil n'a d'`execute` : l'IA PROPOSE, le serveur valide
 * (`parse.ts`), l'utilisateur confirme, puis le serveur exécute (`confirmDump`).
 *
 * Pas de mode strict Anthropic : il limite les schémas à 16 champs nullables au total.
 * Les champs facultatifs sont donc `nullish` (absent ou null = inconnu) et la sortie du modèle
 * est revalidée côté serveur (`parse.ts`). Pas de contraintes de format ici : elles sont
 * appliquées à la normalisation.
 */

const when = dateRefSchema.nullish();

export const dumpToolInputSchemas = {
  createTask: z.object({
    title: z
      .string()
      .describe("What to do, short and actionable, in the user's language."),
    when: when.describe(
      'When it is due or should be reminded, as the user said it. Null if not said.',
    ),
    priority: z
      .enum(PRIORITIES)
      .nullish()
      .describe(
        'Only if the user expresses it ("urgent", "important" → high). Otherwise null.',
      ),
  }),
  createNote: z.object({
    content: z
      .string()
      .describe("The idea or information to keep, in the user's words."),
    tags: z
      .array(z.string())
      .nullish()
      .describe(
        '0 to 3 short lowercase topic tags, only when obvious. Empty array otherwise.',
      ),
  }),
  logExpense: budgetToolInputSchemas.logExpense,
  addSavings: budgetToolInputSchemas.addSavings,
  addShoppingItem: foodToolInputSchemas.addShoppingItem,
  updateFoodProfile: foodToolInputSchemas.updateFoodProfile,
  saveRecipe: foodToolInputSchemas.saveRecipe,
  logReading: readingToolInputSchemas.logReading,
  saveBookNote: readingToolInputSchemas.saveBookNote,
  addBookToList: readingToolInputSchemas.addBookToList,
  logWorkout: sportToolInputSchemas.logWorkout,
  updateSportProfile: sportToolInputSchemas.updateSportProfile,
  logMeal: z.object({
    description: z.string().describe('What was eaten, as said.'),
    meal: z
      .enum(MEAL_MOMENTS)
      .nullish()
      .describe(
        'Which meal, if said or obvious ("ce midi" → lunch). Null otherwise.',
      ),
    when: when.describe('When it was eaten. Null if not said.'),
  }),
  checkHabit: routinesToolInputSchemas.checkHabit,
  createHabit: routinesToolInputSchemas.createHabit,
  saveTripIdea: travelToolInputSchemas.saveTripIdea,
  addBooking: travelToolInputSchemas.addBooking,
  addTripMoment: travelToolInputSchemas.addTripMoment,
  logMood: mentalToolInputSchemas.logMood,
  addGratitude: mentalToolInputSchemas.addGratitude,
  logSleep: sleepToolInputSchemas.logSleep,
  addPetCare: petsToolInputSchemas.addPetCare,
  logPetWeight: petsToolInputSchemas.logPetWeight,
  saveCoupleWish: coupleToolInputSchemas.saveCoupleWish,
  addImportantDate: coupleToolInputSchemas.addImportantDate,
  suggestProfileUpdate: z.object({
    field: z
      .enum(PROFILE_FIELDS)
      .describe(
        'identity: who the user is (job, situation). aspirations: who they want to become. interests: a topic they care about. chronotype: early riser or night owl. dailyTime: free time per day for themselves.',
      ),
    value: z
      .string()
      .describe(
        "New value. identity: short description in the user's language ('développeur freelance'). aspirations / interests: ONE short item to add ('plus spirituel', 'astronomie'). chronotype: exactly 'early' or 'late'. dailyTime: exactly 'lt30', '30to60' or 'gt60'.",
      ),
    reason: z
      .string()
      .describe(
        "One short sentence in the user's language quoting what they said that justifies it.",
      ),
  }),
} satisfies Record<ToolName, z.ZodType>;

export type DumpToolInput<T extends ToolName> = z.infer<
  (typeof dumpToolInputSchemas)[T]
>;

const DESCRIPTIONS: Record<ToolName, string> = {
  createTask:
    'Something to do or to be reminded of: "rappelle-moi de…", "il faut que…", "appeler le dentiste", "don\'t forget to…".',
  createNote:
    'An idea, thought or piece of information worth keeping that is not a task: a gift idea, a quote, a code, a reflection.',
  logExpense: BUDGET_TOOL_DESCRIPTIONS.logExpense,
  addSavings: BUDGET_TOOL_DESCRIPTIONS.addSavings,
  addShoppingItem: FOOD_TOOL_DESCRIPTIONS.addShoppingItem,
  updateFoodProfile: FOOD_TOOL_DESCRIPTIONS.updateFoodProfile,
  saveRecipe: FOOD_TOOL_DESCRIPTIONS.saveRecipe,
  logReading: READING_TOOL_DESCRIPTIONS.logReading,
  saveBookNote: READING_TOOL_DESCRIPTIONS.saveBookNote,
  addBookToList: READING_TOOL_DESCRIPTIONS.addBookToList,
  logWorkout: SPORT_TOOL_DESCRIPTIONS.logWorkout,
  updateSportProfile: SPORT_TOOL_DESCRIPTIONS.updateSportProfile,
  logMeal: 'Something the user ate or drank as a meal or snack.',
  checkHabit: ROUTINES_TOOL_DESCRIPTIONS.checkHabit,
  createHabit: ROUTINES_TOOL_DESCRIPTIONS.createHabit,
  saveTripIdea: TRAVEL_TOOL_DESCRIPTIONS.saveTripIdea,
  addBooking: TRAVEL_TOOL_DESCRIPTIONS.addBooking,
  addTripMoment: TRAVEL_TOOL_DESCRIPTIONS.addTripMoment,
  logMood: MENTAL_TOOL_DESCRIPTIONS.logMood,
  addGratitude: MENTAL_TOOL_DESCRIPTIONS.addGratitude,
  logSleep: SLEEP_TOOL_DESCRIPTIONS.logSleep,
  addPetCare: PETS_TOOL_DESCRIPTIONS.addPetCare,
  logPetWeight: PETS_TOOL_DESCRIPTIONS.logPetWeight,
  saveCoupleWish: COUPLE_TOOL_DESCRIPTIONS.saveCoupleWish,
  addImportantDate: COUPLE_TOOL_DESCRIPTIONS.addImportantDate,
  suggestProfileUpdate:
    "Propose a lasting change to the user's profile when they state something durable about themselves that differs from or adds to their profile (new job, new life goal, new passion, new daily rhythm). Never for one-off events or moods. The user confirms before anything changes.",
};

/** Tous les outils, dans un ordre stable (cache de prompt). */
const ALL_TOOLS = {
  createTask: tool({
    description: DESCRIPTIONS.createTask,
    inputSchema: dumpToolInputSchemas.createTask,
  }),
  createNote: tool({
    description: DESCRIPTIONS.createNote,
    inputSchema: dumpToolInputSchemas.createNote,
  }),
  logExpense: tool({
    description: DESCRIPTIONS.logExpense,
    inputSchema: dumpToolInputSchemas.logExpense,
  }),
  addSavings: tool({
    description: DESCRIPTIONS.addSavings,
    inputSchema: dumpToolInputSchemas.addSavings,
  }),
  addShoppingItem: tool({
    description: DESCRIPTIONS.addShoppingItem,
    inputSchema: dumpToolInputSchemas.addShoppingItem,
  }),
  updateFoodProfile: tool({
    description: DESCRIPTIONS.updateFoodProfile,
    inputSchema: dumpToolInputSchemas.updateFoodProfile,
  }),
  saveRecipe: tool({
    description: DESCRIPTIONS.saveRecipe,
    inputSchema: dumpToolInputSchemas.saveRecipe,
  }),
  logReading: tool({
    description: DESCRIPTIONS.logReading,
    inputSchema: dumpToolInputSchemas.logReading,
  }),
  saveBookNote: tool({
    description: DESCRIPTIONS.saveBookNote,
    inputSchema: dumpToolInputSchemas.saveBookNote,
  }),
  addBookToList: tool({
    description: DESCRIPTIONS.addBookToList,
    inputSchema: dumpToolInputSchemas.addBookToList,
  }),
  logWorkout: tool({
    description: DESCRIPTIONS.logWorkout,
    inputSchema: dumpToolInputSchemas.logWorkout,
  }),
  updateSportProfile: tool({
    description: DESCRIPTIONS.updateSportProfile,
    inputSchema: dumpToolInputSchemas.updateSportProfile,
  }),
  logMeal: tool({
    description: DESCRIPTIONS.logMeal,
    inputSchema: dumpToolInputSchemas.logMeal,
  }),
  checkHabit: tool({
    description: DESCRIPTIONS.checkHabit,
    inputSchema: dumpToolInputSchemas.checkHabit,
  }),
  createHabit: tool({
    description: DESCRIPTIONS.createHabit,
    inputSchema: dumpToolInputSchemas.createHabit,
  }),
  saveTripIdea: tool({
    description: DESCRIPTIONS.saveTripIdea,
    inputSchema: dumpToolInputSchemas.saveTripIdea,
  }),
  addBooking: tool({
    description: DESCRIPTIONS.addBooking,
    inputSchema: dumpToolInputSchemas.addBooking,
  }),
  addTripMoment: tool({
    description: DESCRIPTIONS.addTripMoment,
    inputSchema: dumpToolInputSchemas.addTripMoment,
  }),
  logMood: tool({
    description: DESCRIPTIONS.logMood,
    inputSchema: dumpToolInputSchemas.logMood,
  }),
  addGratitude: tool({
    description: DESCRIPTIONS.addGratitude,
    inputSchema: dumpToolInputSchemas.addGratitude,
  }),
  logSleep: tool({
    description: DESCRIPTIONS.logSleep,
    inputSchema: dumpToolInputSchemas.logSleep,
  }),
  addPetCare: tool({
    description: DESCRIPTIONS.addPetCare,
    inputSchema: dumpToolInputSchemas.addPetCare,
  }),
  logPetWeight: tool({
    description: DESCRIPTIONS.logPetWeight,
    inputSchema: dumpToolInputSchemas.logPetWeight,
  }),
  saveCoupleWish: tool({
    description: DESCRIPTIONS.saveCoupleWish,
    inputSchema: dumpToolInputSchemas.saveCoupleWish,
  }),
  addImportantDate: tool({
    description: DESCRIPTIONS.addImportantDate,
    inputSchema: dumpToolInputSchemas.addImportantDate,
  }),
  suggestProfileUpdate: tool({
    description: DESCRIPTIONS.suggestProfileUpdate,
    inputSchema: dumpToolInputSchemas.suggestProfileUpdate,
  }),
} satisfies Record<ToolName, ToolSet[string]>;

/**
 * Outils proposés au modèle pour un utilisateur : ceux de ses modules actifs + les outils de base.
 * L'ordre reste celui de TOOL_NAMES : deux utilisateurs avec les mêmes modules partagent le cache.
 */
export function buildDumpTools(allowed: ReadonlySet<ToolName>): ToolSet {
  const tools: ToolSet = {};
  for (const name of TOOL_NAMES) {
    if (allowed.has(name)) tools[name] = ALL_TOOLS[name];
  }
  return tools;
}

/**
 * Outil à part (pas une action) : une partie du message relève d'un module désactivé.
 * Proposé seulement si l'utilisateur a au moins un module éteint ; le serveur filtre le reste.
 */
export const SUGGEST_MODULE_TOOL_NAME = 'suggestModule';

export const suggestModuleInputSchema = z.object({
  module: z
    .enum(MODULE_KEYS)
    .describe('The module that is turned off and would handle it.'),
  excerpt: z
    .string()
    .describe(
      "The part of the message it concerns, short, in the user's words (max ~8 words).",
    ),
});

export const SUGGEST_MODULE_TOOL = tool({
  description:
    'Part of the message belongs to a module the user has turned OFF (READING books, FOOD meals and groceries, TRAVEL trips, SPORT workouts, ROUTINES habits, BUDGET spending and savings, MENTAL mood and gratitude, SLEEP nights, PETS animal care, COUPLE partner wishes and important dates). Call once per module concerned. The user will be offered to turn it on.',
  inputSchema: suggestModuleInputSchema,
});

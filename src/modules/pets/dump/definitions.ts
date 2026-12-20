import { z } from 'zod';

import {
  dateRefSchema,
  isValidLocalDate,
  localTodayString,
  resolveDateRef,
} from '../../../dump/dates.js';

import { CARE_KINDS, DEFAULT_REPEAT, SPECIES } from '../care.js';

/** Outils du dump du module Animaux. */
export const PETS_TOOL_NAMES = ['addPetCare', 'logPetWeight'] as const;
export type PetsToolName = (typeof PETS_TOOL_NAMES)[number];

const petFields = {
  pet: z.string().nullish().describe("The pet's name, if said."),
  species: z
    .enum(SPECIES)
    .nullish()
    .describe('Only if said ("mon chat" → cat). Null otherwise.'),
};

export const petsToolInputSchemas = {
  addPetCare: z.object({
    ...petFields,
    kind: z
      .enum(CARE_KINDS)
      .describe(
        'vet = appointment or check-up; deworm = vermifuge; flea = puces.',
      ),
    title: z
      .string()
      .nullish()
      .describe(
        'Only when the kind is not enough ("détartrage"). Null otherwise.',
      ),
    when: dateRefSchema.nullish().describe('When it is planned or was done.'),
    done: z
      .boolean()
      .nullish()
      .describe('true if it was already done ("Rocky vermifugé hier").'),
  }),
  logPetWeight: z.object({
    ...petFields,
    kg: z
      .number()
      .describe('Weight in kilograms: "4,2 kg" → 4.2, "800 g" → 0.8.'),
  }),
};

export const PETS_TOOL_DESCRIPTIONS: Record<PetsToolName, string> = {
  addPetCare:
    'Care for one of the user\'s animals, planned or done: "vaccin de Rocky dans 2 semaines", "véto pour le chat mardi 15h", "Rocky vermifugé hier". Use it instead of createTask.',
  logPetWeight: 'The weight of an animal: "Rocky pèse 12 kg".',
};

const petArgs = {
  /** Animal retrouvé par le serveur ; null : il sera ajouté avec ce nom. */
  petId: z.string().max(64).nullable().default(null),
  pet: z.string().trim().min(1).max(40),
  species: z.enum(SPECIES).nullable().default(null),
};

export const petsArgsSchemas = {
  addPetCare: z.object({
    ...petArgs,
    kind: z.enum(CARE_KINDS),
    title: z
      .string()
      .trim()
      .max(80)
      .nullable()
      .transform((value) => value || null),
    date: z.string().refine(isValidLocalDate, 'invalid_date'),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable(),
    repeatMonths: z.number().int().min(1).max(36).nullable(),
    done: z.boolean().default(false),
  }),
  logPetWeight: z.object({ ...petArgs, kg: z.number().min(0.001).max(200) }),
} as const;

/** Sans nom : remplacé par le vrai animal à l'enrichissement (`enrich.ts`). */
const UNNAMED = '?';

export function normalizePetsCall(
  tool: PetsToolName,
  input: unknown,
  ctx: { now: Date; timeZone: string },
): { tool: PetsToolName; args: Record<string, unknown> } | null {
  if (tool === 'logPetWeight') {
    const parsed = petsToolInputSchemas.logPetWeight.safeParse(input);
    if (!parsed.success) return null;
    return {
      tool,
      args: {
        petId: null,
        pet: parsed.data.pet?.trim() || UNNAMED,
        species: parsed.data.species ?? null,
        kg: Math.round(parsed.data.kg * 1000) / 1000,
      },
    };
  }
  const parsed = petsToolInputSchemas.addPetCare.safeParse(input);
  if (!parsed.success) return null;
  const { kind, when } = parsed.data;
  const done = parsed.data.done ?? false;
  const resolved = resolveDateRef(when, {
    ...ctx,
    direction: done ? 'past' : 'future',
  });
  return {
    tool,
    args: {
      petId: null,
      pet: parsed.data.pet?.trim() || UNNAMED,
      species: parsed.data.species ?? null,
      kind,
      title: parsed.data.title ?? null,
      date: resolved?.date ?? localTodayString(ctx.now, ctx.timeZone),
      time: done ? null : (resolved?.time ?? null),
      repeatMonths: DEFAULT_REPEAT[kind],
      done,
    },
  };
}

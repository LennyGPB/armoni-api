import { z } from 'zod';

import {
  dateRefSchema,
  isValidLocalDate,
  resolveDateRef,
} from '../../../dump/dates.js';

import { DATE_KINDS, WISH_KINDS } from '../dates.js';

/** Outils du dump du module Couple. */
export const COUPLE_TOOL_NAMES = [
  'saveCoupleWish',
  'addImportantDate',
] as const;
export type CoupleToolName = (typeof COUPLE_TOOL_NAMES)[number];

export const coupleToolInputSchemas = {
  saveCoupleWish: z.object({
    text: z
      .string()
      .describe('The wish, short: "Le resto japonais rue Oberkampf".'),
    detail: z.string().nullish().describe('Anything else said about it.'),
    kind: z
      .enum(WISH_KINDS)
      .describe(
        'outing: to do together (restaurant, show, walk). gift: to offer.',
      ),
    when: dateRefSchema
      .nullish()
      .describe('Only when the outing is already planned on a day.'),
  }),
  addImportantDate: z.object({
    title: z.string().describe('"Anniversaire de Léa", "Notre rencontre".'),
    kind: z.enum(DATE_KINDS).describe('anniversary = of the couple.'),
    when: dateRefSchema.describe('The date, with its year if said.'),
  }),
};

export const COUPLE_TOOL_DESCRIPTIONS: Record<CoupleToolName, string> = {
  saveCoupleWish:
    'Something the user\'s partner would like, or an outing for the two of them: "elle a parlé de ce resto", "il rêve d\'un vinyle de Daft Punk", "ciné avec Léa samedi". Use it instead of createNote or createTask. Keep the pronoun the user said (elle / il); never guess another one.',
  addImportantDate:
    'A date that matters for the couple: partner\'s birthday, anniversary of the couple ("notre anniversaire c\'est le 14 juin").',
};

const text = (max: number) => z.string().trim().min(1).max(max);
const localDate = z.string().refine(isValidLocalDate, 'invalid_date');

export const coupleArgsSchemas = {
  saveCoupleWish: z.object({
    text: text(160),
    detail: z
      .string()
      .trim()
      .max(400)
      .nullable()
      .transform((value) => value || null),
    kind: z.enum(WISH_KINDS),
    plannedOn: localDate.nullable(),
  }),
  addImportantDate: z.object({
    title: text(80),
    kind: z.enum(DATE_KINDS),
    date: localDate,
    yearly: z.boolean(),
  }),
} as const;

export function normalizeCoupleCall(
  tool: CoupleToolName,
  input: unknown,
  ctx: { now: Date; timeZone: string },
): { tool: CoupleToolName; args: Record<string, unknown> } | null {
  if (tool === 'saveCoupleWish') {
    const parsed = coupleToolInputSchemas.saveCoupleWish.safeParse(input);
    if (!parsed.success) return null;
    const { kind, when } = parsed.data;
    return {
      tool,
      args: {
        text: parsed.data.text,
        detail: parsed.data.detail ?? null,
        kind,
        plannedOn:
          kind === 'outing'
            ? (resolveDateRef(when, { ...ctx, direction: 'future' })?.date ??
              null)
            : null,
      },
    };
  }
  const parsed = coupleToolInputSchemas.addImportantDate.safeParse(input);
  if (!parsed.success) return null;
  const date = resolveDateRef(parsed.data.when, {
    ...ctx,
    direction: 'future',
  })?.date;
  return date
    ? {
        tool,
        args: {
          title: parsed.data.title,
          kind: parsed.data.kind,
          date,
          yearly: parsed.data.kind !== 'other',
        },
      }
    : null;
}

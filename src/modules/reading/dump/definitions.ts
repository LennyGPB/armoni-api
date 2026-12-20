import { z } from 'zod';

import { isLocalDay } from '../../../daily/day.js';

import {
  dateRefSchema,
  localTodayString,
  resolveDateRef,
  type DateRef,
} from '../../../dump/dates.js';

import { NOTE_KINDS } from '../types.js';

/**
 * Outils du dump propres au module Lecture (partie partagée client / serveur) :
 * schémas vus par l'IA, arguments normalisés (validés au client et à la validation),
 * normalisation pure. L'exécution (base de données) est dans `./execute.ts` (serveur).
 */

export const READING_TOOL_NAMES = [
  'logReading',
  'saveBookNote',
  'addBookToList',
] as const;
export type ReadingToolName = (typeof READING_TOOL_NAMES)[number];

/** Ce que dit l'utilisateur de sa lecture. */
export const READING_EVENTS = [
  'pages_read',
  'at_page',
  'percent',
  'session',
  'started',
  'finished',
  'abandoned',
] as const;
export type ReadingEventKey = (typeof READING_EVENTS)[number];

export const LIST_STATUSES = ['TO_READ', 'READING', 'READ'] as const;

// ─── Schémas vus par l'IA (champs facultatifs : « nullish ») ─

const when = dateRefSchema.nullish();

export const readingToolInputSchemas = {
  logReading: z.object({
    book: z
      .string()
      .describe('Book title as the user said it (fix only obvious typos).'),
    author: z
      .string()
      .nullish()
      .describe('Author only if the user names them.'),
    event: z
      .enum(READING_EVENTS)
      .describe(
        'pages_read: "j\'ai lu 20 pages" (use pages). at_page: "j\'en suis à la page 150" (use page). percent: "je suis à 40 %" (use percent). session: read without numbers ("j\'ai lu Dune ce soir"). started: "j\'ai commencé X". finished: "j\'ai fini X". abandoned: "j\'abandonne X".',
      ),
    pages: z
      .number()
      .nullish()
      .describe('Pages read this time, for pages_read only.'),
    page: z.number().nullish().describe('Page reached, for at_page only.'),
    percent: z
      .number()
      .nullish()
      .describe('Percentage reached, for percent only.'),
    note: z
      .string()
      .nullish()
      .describe("The user's opinion about the book, if any."),
    when: when.describe('When it happened. Null if not said.'),
  }),
  saveBookNote: z.object({
    book: z.string().describe('Book title.'),
    author: z
      .string()
      .nullish()
      .describe('Author only if the user names them.'),
    kind: z
      .enum(NOTE_KINDS)
      .describe(
        "QUOTE: a sentence from the book. THOUGHT: the user's own idea or opinion.",
      ),
    content: z
      .string()
      .describe(
        "The quote exactly as given, or the thought in the user's words.",
      ),
    page: z.number().nullish().describe('Page, only if said.'),
  }),
  addBookToList: z.object({
    book: z.string().describe('Book title.'),
    author: z
      .string()
      .nullish()
      .describe('Author only if the user names them.'),
    status: z
      .enum(LIST_STATUSES)
      .nullish()
      .describe(
        'TO_READ by default (« ajoute X à ma liste », « je veux lire X »). READING or READ only if the user says so.',
      ),
  }),
} as const;

export const READING_TOOL_DESCRIPTIONS: Record<ReadingToolName, string> = {
  logReading:
    'Reading activity on a book: pages read, page or percentage reached, a reading session, or starting, finishing or abandoning a book.',
  saveBookNote:
    'A quote from a book or a thought about a book the user wants to keep: "dans Dune, la peur tue l\'esprit, j\'adore".',
  addBookToList:
    'A book the user wants to add to their library or reading list: "ajoute Sapiens à ma liste", "je veux lire X".',
};

// ─── Arguments normalisés ────────────────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value ? value : null));
const localDate = z.string().refine(isLocalDay);

/** Livre retrouvé par le serveur à l'analyse (bibliothèque ou catalogue). */
const resolvedBook = {
  /** Livre du catalogue (null si pas encore retrouvé : le serveur le cherchera à la validation). */
  bookId: z.string().max(64).nullable(),
  cover: z.string().url().max(500).nullable(),
  /** Déjà dans la bibliothèque de l'utilisateur ? */
  inLibrary: z.boolean(),
};

export const readingArgsSchemas = {
  logReading: z
    .object({
      book: text(200),
      author: optionalText(120),
      event: z.enum(READING_EVENTS),
      pages: z.number().int().positive().max(5000).nullable(),
      page: z.number().int().positive().max(10000).nullable(),
      percent: z.number().min(0).max(100).nullable(),
      note: optionalText(1000),
      date: localDate,
      ...resolvedBook,
    })
    .superRefine((args, ctx) => {
      // Chaque événement chiffré a besoin de son chiffre.
      const missing =
        (args.event === 'pages_read' && args.pages === null && 'pages') ||
        (args.event === 'at_page' && args.page === null && 'page') ||
        (args.event === 'percent' && args.percent === null && 'percent');
      if (missing)
        ctx.addIssue({ code: 'custom', path: [missing], message: 'required' });
    }),
  saveBookNote: z.object({
    book: text(200),
    author: optionalText(120),
    kind: z.enum(NOTE_KINDS),
    content: text(1000),
    page: z.number().int().positive().max(10000).nullable(),
    ...resolvedBook,
  }),
  addBookToList: z.object({
    book: text(200),
    author: optionalText(120),
    status: z.enum(LIST_STATUSES),
    ...resolvedBook,
  }),
} as const;

export type ReadingArgs<T extends ReadingToolName> = z.output<
  (typeof readingArgsSchemas)[T]
>;

// ─── Normalisation (pure) ────────────────────────────────────

type NormalizeContext = { now: Date; timeZone: string };

const positiveInt = (value: number | null | undefined, max: number) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? null
    : Math.round(value) > 0 && Math.round(value) <= max
      ? Math.round(value)
      : null;

const pastDate = (when: DateRef | null | undefined, ctx: NormalizeContext) =>
  resolveDateRef(when, { ...ctx, direction: 'past' })?.date ??
  localTodayString(ctx.now, ctx.timeZone);

const unresolved = { bookId: null, cover: null, inLibrary: false };

/** Appel brut de l'IA → arguments candidats (validés ensuite par le schéma du cœur du dump). */
export function normalizeReadingCall(
  tool: ReadingToolName,
  input: unknown,
  ctx: NormalizeContext,
): { tool: ReadingToolName; args: Record<string, unknown> } | null {
  switch (tool) {
    case 'logReading': {
      const parsed = readingToolInputSchemas.logReading.safeParse(input);
      if (!parsed.success) return null;
      const d = parsed.data;
      const percent =
        d.percent !== null &&
        d.percent !== undefined &&
        d.percent >= 0 &&
        d.percent <= 100
          ? d.percent
          : null;
      return {
        tool,
        args: {
          book: d.book,
          author: d.author ?? null,
          event: d.event,
          pages: positiveInt(d.pages, 5000),
          page: positiveInt(d.page, 10000),
          percent,
          note: d.note ?? null,
          date: pastDate(d.when, ctx),
          ...unresolved,
        },
      };
    }
    case 'saveBookNote': {
      const parsed = readingToolInputSchemas.saveBookNote.safeParse(input);
      if (!parsed.success) return null;
      const d = parsed.data;
      return {
        tool,
        args: {
          book: d.book,
          author: d.author ?? null,
          kind: d.kind,
          content: d.content,
          page: positiveInt(d.page, 10000),
          ...unresolved,
        },
      };
    }
    case 'addBookToList': {
      const parsed = readingToolInputSchemas.addBookToList.safeParse(input);
      if (!parsed.success) return null;
      const d = parsed.data;
      return {
        tool,
        args: {
          book: d.book,
          author: d.author ?? null,
          status: d.status ?? 'TO_READ',
          ...unresolved,
        },
      };
    }
  }
}

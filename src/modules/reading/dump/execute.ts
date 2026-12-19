import type { Prisma } from '../../../generated/prisma/client.js';
import { toInstant } from '../../../dump/dates.js';
import type { ProposedAction } from '../../../dump/schemas.js';
import { prisma } from '../../../prisma/client.js';

import { resolveBook } from '../catalog/index.js';
import { readingArgsSchemas } from './definitions.js';
import {
  applyReadingEvent,
  type ReadingEvent,
  type ReadingState,
} from '../progress.js';
import type {
  DumpExecuteContext,
  ModuleContext,
  ModuleDumpTools,
} from '../../types.js';

type Tx = Prisma.TransactionClient;
type Action<T extends ProposedAction['tool']> = Extract<
  ProposedAction,
  { tool: T }
>;
type BookAction = Action<'logReading' | 'saveBookNote' | 'addBookToList'>;

/** Avant la transaction : garantit un `bookId` valide (catalogue, ou fiche minimale). */
async function ensureBook<A extends BookAction>(
  ctx: ModuleContext,
  action: A,
): Promise<A> {
  if (action.args.bookId) {
    const exists = await prisma.book.findUnique({
      where: { id: action.args.bookId },
      select: { id: true },
    });
    if (exists) return action;
  }
  const book = await resolveBook(
    { title: action.args.book, author: action.args.author },
    { locale: ctx.locale, create: true },
  );
  return { ...action, args: { ...action.args, bookId: book?.id ?? null } };
}

function toEvent(args: Action<'logReading'>['args']): ReadingEvent | null {
  switch (args.event) {
    case 'pages_read':
      return args.pages !== null
        ? { kind: 'pages_read', pages: args.pages }
        : null;
    case 'at_page':
      return args.page !== null ? { kind: 'at_page', page: args.page } : null;
    case 'percent':
      return args.percent !== null
        ? { kind: 'percent', percent: args.percent }
        : null;
    case 'started':
      return { kind: 'started' };
    case 'finished':
      return { kind: 'finished' };
    case 'abandoned':
      return { kind: 'abandoned' };
    case 'session':
      return null;
  }
}

async function logReading(
  tx: Tx,
  ctx: DumpExecuteContext,
  action: Action<'logReading'>,
) {
  await writeReadingLog(tx, ctx, action.args);
}

/** Contexte d'écriture : le dump d'origine, ou null (check-in du soir). */
type LogContext = Omit<DumpExecuteContext, 'dumpId'> & {
  dumpId: string | null;
};

async function writeReadingLog(
  tx: Tx,
  ctx: LogContext,
  args: Action<'logReading'>['args'],
) {
  if (!args.bookId) return;
  const [userBook, book] = await Promise.all([
    tx.userBook.findUnique({
      where: { userId_bookId: { userId: ctx.userId, bookId: args.bookId } },
    }),
    tx.book.findUnique({
      where: { id: args.bookId },
      select: { pageCount: true, title: true },
    }),
  ]);
  const event = toEvent(args);
  const before = userBook?.progressPages ?? 0;
  let pagesThisSession = args.event === 'pages_read' ? args.pages : null;

  // La progression n'est mise à jour que si le livre est dans la bibliothèque
  // (l'utilisateur a pu supprimer la carte « Ajouter à ta bibliothèque ? »).
  if (userBook && (event || args.event === 'session')) {
    const state: ReadingState = {
      status: userBook.status,
      progressPages: userBook.progressPages,
      progressPercent: userBook.progressPercent,
      startedAt: userBook.startedAt,
      finishedAt: userBook.finishedAt,
    };
    const next = event
      ? applyReadingEvent(state, event, book?.pageCount ?? null, ctx.now)
      : applyReadingEvent(
          state,
          { kind: 'pages_read', pages: 0 },
          book?.pageCount ?? null,
          ctx.now,
        );
    await tx.userBook.update({ where: { id: userBook.id }, data: next });
    if (args.event === 'at_page' || args.event === 'percent') {
      pagesThisSession =
        next.progressPages !== null
          ? Math.max(0, next.progressPages - before)
          : null;
    }
  }

  // Historique des sessions : un READING_LOG pour toute lecture (pas pour un simple changement de statut).
  if (['pages_read', 'at_page', 'percent', 'session'].includes(args.event)) {
    await tx.item.create({
      data: {
        userId: ctx.userId,
        type: 'READING_LOG',
        module: 'READING',
        title: book?.title ?? args.book,
        data: {
          bookId: args.bookId,
          book: args.book,
          event: args.event,
          pages: pagesThisSession,
          page: args.page,
          percent: args.percent,
        },
        date: toInstant(args.date, null, ctx.timeZone),
        sourceDumpId: ctx.dumpId,
      },
    });
  }
  if (args.note) {
    await tx.bookNote.create({
      data: {
        userId: ctx.userId,
        bookId: args.bookId,
        kind: 'THOUGHT',
        content: args.note,
        sourceDumpId: ctx.dumpId,
      },
    });
  }
}

async function addBookToList(
  tx: Tx,
  ctx: DumpExecuteContext,
  action: Action<'addBookToList'>,
) {
  const { bookId, status } = action.args;
  if (!bookId) return;
  const dates = {
    startedAt: status === 'READING' || status === 'READ' ? ctx.now : null,
    finishedAt: status === 'READ' ? ctx.now : null,
    progressPercent: status === 'READ' ? 100 : null,
  };
  const existing = await tx.userBook.findUnique({
    where: { userId_bookId: { userId: ctx.userId, bookId } },
  });
  if (!existing) {
    await tx.userBook.create({
      data: { userId: ctx.userId, bookId, status, ...dates },
    });
  } else if (existing.status !== status) {
    await tx.userBook.update({
      where: { id: existing.id },
      data: {
        status,
        startedAt: existing.startedAt ?? dates.startedAt,
        finishedAt: status === 'READ' ? ctx.now : existing.finishedAt,
        progressPercent: status === 'READ' ? 100 : existing.progressPercent,
      },
    });
  }
}

async function saveBookNote(
  tx: Tx,
  ctx: DumpExecuteContext,
  action: Action<'saveBookNote'>,
) {
  const { bookId, kind, content, page } = action.args;
  if (!bookId) return;
  await tx.bookNote.create({
    data: {
      userId: ctx.userId,
      bookId,
      kind,
      content,
      page,
      sourceDumpId: ctx.dumpId,
    },
  });
}

export const readingDumpTools: ModuleDumpTools = {
  logReading: { prepare: ensureBook, execute: logReading },
  saveBookNote: { prepare: ensureBook, execute: saveBookNote },
  addBookToList: { prepare: ensureBook, execute: addBookToList },
};

/**
 * Session de lecture hors dump (check-in du soir, mode lecture) :
 * même logique que le dump (progression + READING_LOG).
 */
export async function logReadingSession(
  tx: Tx,
  ctx: LogContext,
  input: {
    bookId: string;
    title: string;
    /** Pages lues ; ou `page`, la page atteinte. */
    pages: number | null;
    page?: number | null;
    date: string;
  },
): Promise<void> {
  const args = readingArgsSchemas.logReading.parse({
    book: input.title,
    author: null,
    event:
      input.page != null ? 'at_page' : input.pages ? 'pages_read' : 'session',
    pages: input.pages,
    page: input.page ?? null,
    percent: null,
    note: null,
    date: input.date,
    bookId: input.bookId,
    cover: null,
    inLibrary: true,
  });
  await writeReadingLog(tx, ctx, args);
}

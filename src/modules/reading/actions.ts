import { errorName } from '../../common/error-name.js';
import { revalidatePath } from '../../rpc/next.js';
import { getLocale } from '../../rpc/next.js';
import { z } from 'zod';

import { auth } from '../../rpc/next.js';
import { getUserClock } from '../../daily/clock.js';
import { prisma } from '../../prisma/client.js';

import {
  generateRecommendations,
  needsRecommendations,
} from './ai/recommend.js';
import { resolveBook } from './catalog/index.js';
import { logReadingSession } from './dump/execute.js';
import { applyReadingEvent, type ReadingState } from './progress.js';
import { NOTE_KINDS, READING_STATUSES } from './types.js';

/** Actions serveur du module Lecture : session vérifiée et entrées validées (Zod) à chaque appel. */

export type ReadingActionResult =
  | { ok: true }
  | { ok: false; error: 'unauthorized' | 'invalid' | 'not_found' | 'failed' };

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

async function locale(): Promise<'fr' | 'en'> {
  return (await getLocale()) === 'en' ? 'en' : 'fr';
}

function refresh(bookId?: string) {
  revalidatePath('/reading');
  revalidatePath('/');
  if (bookId) revalidatePath(`/reading/${bookId}`);
}

const idSchema = z.string().min(1).max(64);

// ─── Bibliothèque ────────────────────────────────────────────

const addBookSchema = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().max(120).nullable(),
  status: z.enum(READING_STATUSES),
});

/** Ajout manuel (recherche de la bibliothèque) : retrouve le livre ou crée une fiche minimale. */
export async function addBook(input: unknown): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = addBookSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { title, author, status } = parsed.data;
  const book = await resolveBook(
    { title, author },
    { locale: await locale(), create: true },
  );
  if (!book) return { ok: false, error: 'not_found' };
  const now = new Date();
  await prisma.userBook.upsert({
    where: { userId_bookId: { userId: id, bookId: book.id } },
    create: {
      userId: id,
      bookId: book.id,
      status,
      startedAt: status === 'READING' || status === 'READ' ? now : null,
      finishedAt: status === 'READ' ? now : null,
      progressPercent: status === 'READ' ? 100 : null,
    },
    update: { status },
  });
  refresh(book.id);
  return { ok: true };
}

const progressSchema = z.object({
  bookId: idSchema,
  page: z.number().int().min(0).max(10000).nullable(),
  percent: z.number().min(0).max(100).nullable(),
});

/** Progression modifiée à la main (page ou pourcentage). */
export async function updateProgress(
  input: unknown,
): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = progressSchema.safeParse(input);
  if (
    !parsed.success ||
    (parsed.data.page === null && parsed.data.percent === null)
  ) {
    return { ok: false, error: 'invalid' };
  }
  const { bookId, page, percent } = parsed.data;
  const entry = await prisma.userBook.findUnique({
    where: { userId_bookId: { userId: id, bookId } },
    include: { book: { select: { pageCount: true } } },
  });
  if (!entry) return { ok: false, error: 'not_found' };
  const state: ReadingState = {
    status: entry.status,
    progressPages: entry.progressPages,
    progressPercent: entry.progressPercent,
    startedAt: entry.startedAt,
    finishedAt: entry.finishedAt,
  };
  const next = applyReadingEvent(
    state,
    page !== null
      ? { kind: 'at_page', page }
      : { kind: 'percent', percent: percent ?? 0 },
    entry.book.pageCount,
    new Date(),
  );
  await prisma.userBook.update({ where: { id: entry.id }, data: next });
  refresh(bookId);
  return { ok: true };
}

const sessionSchema = z.object({
  bookId: idSchema,
  page: z.number().int().min(0).max(10000).nullable(),
});

/**
 * Fin d'une lecture (mode lecture) : la page atteinte, ou null. Comme le dump : progression et
 * session du jour (elle compte pour l'XP et les quêtes).
 */
export async function logReadingAction(
  input: unknown,
): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = sessionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { bookId, page } = parsed.data;
  const entry = await prisma.userBook.findUnique({
    where: { userId_bookId: { userId: id, bookId } },
    select: { book: { select: { title: true } } },
  });
  if (!entry) return { ok: false, error: 'not_found' };
  const clock = await getUserClock(id);
  await prisma.$transaction((tx) =>
    logReadingSession(
      tx,
      {
        userId: id,
        locale: clock.locale,
        timeZone: clock.timeZone,
        dumpId: null,
        now: new Date(),
      },
      { bookId, title: entry.book.title, pages: null, page, date: clock.today },
    ),
  );
  refresh(bookId);
  return { ok: true };
}

const statusSchema = z.object({
  bookId: idSchema,
  status: z.enum(READING_STATUSES),
});

export async function setReadingStatus(
  input: unknown,
): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { bookId, status } = parsed.data;
  const entry = await prisma.userBook.findUnique({
    where: { userId_bookId: { userId: id, bookId } },
    include: { book: { select: { pageCount: true } } },
  });
  if (!entry) return { ok: false, error: 'not_found' };
  const event =
    status === 'READING'
      ? 'started'
      : status === 'READ'
        ? 'finished'
        : status === 'ABANDONED'
          ? 'abandoned'
          : null;
  const data = event
    ? applyReadingEvent(
        {
          status: entry.status,
          progressPages: entry.progressPages,
          progressPercent: entry.progressPercent,
          startedAt: entry.startedAt,
          finishedAt: entry.finishedAt,
        },
        { kind: event },
        entry.book.pageCount,
        new Date(),
      )
    : { status };
  await prisma.userBook.update({ where: { id: entry.id }, data });
  refresh(bookId);
  return { ok: true };
}

const ratingSchema = z.object({
  bookId: idSchema,
  rating: z.number().int().min(1).max(5).nullable(),
});

export async function setRating(input: unknown): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = ratingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { count } = await prisma.userBook.updateMany({
    where: { userId: id, bookId: parsed.data.bookId },
    data: { rating: parsed.data.rating },
  });
  if (count === 0) return { ok: false, error: 'not_found' };
  refresh(parsed.data.bookId);
  return { ok: true };
}

// ─── Notes et citations ──────────────────────────────────────

const noteSchema = z.object({
  bookId: idSchema,
  kind: z.enum(NOTE_KINDS),
  content: z.string().trim().min(1).max(1000),
  page: z.number().int().positive().max(10000).nullable(),
});

export async function addBookNote(
  input: unknown,
): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const book = await prisma.book.findUnique({
    where: { id: parsed.data.bookId },
    select: { id: true },
  });
  if (!book) return { ok: false, error: 'not_found' };
  await prisma.bookNote.create({ data: { userId: id, ...parsed.data } });
  refresh(parsed.data.bookId);
  return { ok: true };
}

export async function deleteBookNote(
  noteId: unknown,
): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = idSchema.safeParse(noteId);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const note = await prisma.bookNote.findFirst({
    where: { id: parsed.data, userId: id },
  });
  if (!note) return { ok: false, error: 'not_found' };
  await prisma.bookNote.delete({ where: { id: note.id } });
  refresh(note.bookId);
  return { ok: true };
}

// ─── Recommandations ─────────────────────────────────────────

const recoSchema = z.object({
  recoId: idSchema,
  action: z.enum(['add', 'already_read', 'dismiss']),
});

/** J'ajoute (à lire) / Déjà lu (lu) / Pas pour moi. */
export async function answerRecommendation(
  input: unknown,
): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = recoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const reco = await prisma.bookRecommendation.findFirst({
    where: { id: parsed.data.recoId, userId: id, status: 'ACTIVE' },
  });
  if (!reco) return { ok: false, error: 'not_found' };

  const { action } = parsed.data;
  const status =
    action === 'add'
      ? 'ADDED'
      : action === 'already_read'
        ? 'ALREADY_READ'
        : 'DISMISSED';
  await prisma.$transaction(async (tx) => {
    await tx.bookRecommendation.update({
      where: { id: reco.id },
      data: { status },
    });
    if (action !== 'dismiss') {
      const read = action === 'already_read';
      await tx.userBook.upsert({
        where: { userId_bookId: { userId: id, bookId: reco.bookId } },
        create: {
          userId: id,
          bookId: reco.bookId,
          status: read ? 'READ' : 'TO_READ',
          finishedAt: read ? new Date() : null,
          progressPercent: read ? 100 : null,
        },
        update: {},
      });
    }
  });
  refresh(reco.bookId);
  return { ok: true };
}

/** « Nouvelles recos » : un nouveau lot, quel que soit le nombre de recos actives. */
export async function refreshRecommendations(): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  try {
    await generateRecommendations(id);
  } catch (error) {
    console.error('[reading] recos', errorName(error));
    return { ok: false, error: 'failed' };
  }
  refresh();
  return { ok: true };
}

/** Automatique (à l'ouverture de /reading) : un lot seulement s'il reste moins de 3 recos actives. */
export async function ensureRecommendations(): Promise<ReadingActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (!(await needsRecommendations(id))) return { ok: true };
  return refreshRecommendations();
}

import { z } from 'zod';

import { getUserClock } from '../../daily/clock.js';
import { dayBounds, localDay, shiftDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';

import { ensureCoverColors } from './catalog/cover-color.js';
import { eveningsLeft, progressOf } from './progress.js';
import type { ReadingStatusKey, RecommendationCategoryKey } from './types.js';

/** Lectures des pages et composants du module (serveur uniquement). */

export type BookView = {
  id: string;
  title: string;
  author: string | null;
  coverUrl: string | null;
  pageCount: number | null;
};

export type LibraryEntry = BookView & {
  userBookId: string;
  /** Couleur de la couverture (#rrggbb), seulement pour les livres en cours. */
  coverColor: string | null;
  status: ReadingStatusKey;
  progress: number;
  progressPages: number | null;
  rating: number | null;
  eveningsLeft: number | null;
};

export type RecommendationView = {
  id: string;
  category: RecommendationCategoryKey;
  reason: string;
  book: BookView;
};

const logDataSchema = z.object({
  bookId: z.string().optional(),
  pages: z.number().nullable().optional(),
});

const RECENT_DAYS = 14;

const bookSelect = {
  id: true,
  title: true,
  authors: true,
  coverUrl: true,
  coverColor: true,
  pageCount: true,
} as const;

function toView(book: {
  id: string;
  title: string;
  authors: string[];
  coverUrl: string | null;
  pageCount: number | null;
}): BookView {
  return {
    id: book.id,
    title: book.title,
    author: book.authors[0] ?? null,
    coverUrl: book.coverUrl,
    pageCount: book.pageCount,
  };
}

/** Sessions de lecture des 14 derniers jours, par livre (pages et date). */
async function recentSessionsByBook(
  userId: string,
): Promise<Map<string, { pages: number; date: Date }[]>> {
  const since = new Date(Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000);
  const logs = await prisma.item.findMany({
    where: { userId, type: 'READING_LOG', createdAt: { gte: since } },
    select: { data: true, date: true, createdAt: true },
  });
  const byBook = new Map<string, { pages: number; date: Date }[]>();
  for (const log of logs) {
    const parsed = logDataSchema.safeParse(log.data);
    if (!parsed.success || !parsed.data.bookId || !parsed.data.pages) continue;
    const session = {
      pages: parsed.data.pages,
      date: log.date ?? log.createdAt,
    };
    byBook.set(parsed.data.bookId, [
      ...(byBook.get(parsed.data.bookId) ?? []),
      session,
    ]);
  }
  return byBook;
}

/** Rythme déclaré à l'onboarding (faute d'historique). */
async function declaredPace(userId: string): Promise<string | null> {
  const reading = await prisma.userModule.findUnique({
    where: { userId_key: { userId, key: 'READING' } },
    select: { settings: true },
  });
  const parsed = z.object({ pace: z.string() }).safeParse(reading?.settings);
  return parsed.success ? parsed.data.pace : null;
}

export async function getLibrary(userId: string): Promise<LibraryEntry[]> {
  const [entries, recent, pace] = await Promise.all([
    prisma.userBook.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      include: { book: { select: bookSelect } },
    }),
    recentSessionsByBook(userId),
    declaredPace(userId),
  ]);
  // Couleurs de couverture : seulement pour les livres en cours (goutte du tube).
  const colors = await ensureCoverColors(
    entries
      .filter((entry) => entry.status === 'READING')
      .map((entry) => entry.book),
  );
  return entries.map((entry) => ({
    ...toView(entry.book),
    userBookId: entry.id,
    coverColor: colors.get(entry.book.id) ?? null,
    status: entry.status,
    progress: progressOf(entry, entry.book.pageCount),
    progressPages: entry.progressPages,
    rating: entry.rating,
    eveningsLeft:
      entry.status === 'READING'
        ? eveningsLeft({
            pageCount: entry.book.pageCount,
            progressPages: entry.progressPages,
            progressPercent: entry.progressPercent,
            recentSessions: recent.get(entry.book.id) ?? [],
            now: new Date(),
            pace,
          })
        : null,
  }));
}

/** Les 7 derniers jours (aujourd'hui compris) : a-t-il lu ? */
export async function getReadingWeek(
  userId: string,
): Promise<{ day: string; read: boolean }[]> {
  const clock = await getUserClock(userId);
  const first = shiftDay(clock.today, -6);
  const since = dayBounds(first, clock.timeZone).start;
  const logs = await prisma.item.findMany({
    where: {
      userId,
      type: 'READING_LOG',
      OR: [{ date: { gte: since } }, { date: null, createdAt: { gte: since } }],
    },
    select: { date: true, createdAt: true },
  });
  const read = new Set(
    logs.map((log) => localDay(log.date ?? log.createdAt, clock.timeZone)),
  );
  return Array.from({ length: 7 }, (_, i) => {
    const day = shiftDay(first, i);
    return { day, read: read.has(day) };
  });
}

export async function getActiveRecommendations(
  userId: string,
): Promise<RecommendationView[]> {
  const recos = await prisma.bookRecommendation.findMany({
    where: { userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' },
    include: { book: { select: bookSelect } },
  });
  return recos.map((reco) => ({
    id: reco.id,
    category: reco.category,
    reason: reco.reason,
    book: toView(reco.book),
  }));
}

/**
 * En dessous de ce nombre de notes, la moyenne n'est pas affichée : avec 2 notes, connaître
 * la sienne suffirait à deviner celle de l'autre lecteur.
 */
export const COMMUNITY_MIN_RATINGS = 3;

/** Moyenne anonyme des notes de tous les lecteurs (seuls la moyenne et le nombre sortent). */
async function communityRating(
  bookId: string,
): Promise<{ average: number; count: number } | null> {
  const result = await prisma.userBook.aggregate({
    where: { bookId, rating: { not: null } },
    _avg: { rating: true },
    _count: { rating: true },
  });
  const count = result._count.rating;
  const average = result._avg.rating;
  return average !== null && count >= COMMUNITY_MIN_RATINGS
    ? { average, count }
    : null;
}

export async function getBookDetail(userId: string, bookId: string) {
  const [book, userBook, notes, logs, recent, pace, community] =
    await Promise.all([
      prisma.book.findUnique({ where: { id: bookId } }),
      prisma.userBook.findUnique({
        where: { userId_bookId: { userId, bookId } },
      }),
      prisma.bookNote.findMany({
        where: { userId, bookId },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.item.findMany({
        where: {
          userId,
          type: 'READING_LOG',
          data: { path: ['bookId'], equals: bookId },
        },
        orderBy: { date: 'desc' },
        take: 30,
        select: { id: true, date: true, createdAt: true, data: true },
      }),
      recentSessionsByBook(userId),
      declaredPace(userId),
      communityRating(bookId),
    ]);
  if (!book) return null;
  const coverColor = userBook
    ? ((await ensureCoverColors([book])).get(book.id) ?? null)
    : book.coverColor;
  return {
    book,
    coverColor,
    userBook,
    progress: userBook ? progressOf(userBook, book.pageCount) : 0,
    eveningsLeft:
      userBook?.status === 'READING'
        ? eveningsLeft({
            pageCount: book.pageCount,
            progressPages: userBook.progressPages,
            progressPercent: userBook.progressPercent,
            recentSessions: recent.get(bookId) ?? [],
            now: new Date(),
            pace,
          })
        : null,
    notes,
    community,
    sessions: logs.map((log) => {
      const parsed = logDataSchema.safeParse(log.data);
      return {
        id: log.id,
        date: log.date ?? log.createdAt,
        pages: parsed.success ? (parsed.data.pages ?? null) : null,
      };
    }),
  };
}

/** Données de la carte d'accueil : premier livre en cours, sinon la meilleure reco. */
export async function getHomeCardData(userId: string) {
  const [reading, reco] = await Promise.all([
    getLibrary(userId).then((library) =>
      library.filter((entry) => entry.status === 'READING'),
    ),
    prisma.bookRecommendation.findFirst({
      where: { userId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      include: { book: { select: bookSelect } },
    }),
  ]);
  return {
    current: reading[0] ?? null,
    readingCount: reading.length,
    nextReco: reco ? { reason: reco.reason, book: toView(reco.book) } : null,
  };
}

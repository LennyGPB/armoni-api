import type { Book } from '../../../generated/prisma/client.js';
import type { Locale } from '../../../common/locale.js';
import { currentUserId } from '../../../rpc/next.js';
import { prisma } from '../../../prisma/client.js';

import {
  authorMatches,
  normalizeTitle,
  titleScore,
  MATCH_THRESHOLD,
} from '../match.js';
import type { BookCandidate } from '../types.js';
import { cachedSearch } from './cache.js';
import { googleBooksEnabled, searchGoogleBooks } from './google.js';
import { searchOpenLibrary } from './open-library.js';

/**
 * Catalogue de livres : Google Books d'abord (éditions dans la langue de l'utilisateur en priorité),
 * Open Library en secours. Recherches en cache 7 jours. Serveur uniquement.
 */

/**
 * Tri : proximité avec ce qui a été tapé (titre ou auteur) d'abord, puis langue de l'utilisateur,
 * couverture et nombre de pages.
 */
function rank(
  candidates: BookCandidate[],
  locale: Locale,
  query?: string,
): BookCandidate[] {
  const relevance = (c: BookCandidate) => {
    if (!query) return 0;
    const byTitle = titleScore(query, c.title);
    const byAuthor = c.authors.some(
      (author) => titleScore(query, author) >= 0.6,
    )
      ? 0.6
      : 0;
    return Math.max(byTitle, byAuthor);
  };
  const score = (c: BookCandidate) =>
    Math.round(relevance(c) * 10) * 10 +
    (c.language === locale ? 4 : 0) +
    (c.coverUrl ? 2 : 0) +
    (c.pageCount ? 1 : 0);
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort(
      (a, b) => score(b.candidate) - score(a.candidate) || a.index - b.index,
    )
    .map(({ candidate }) => candidate);
}

/** Supprime les doublons (même titre normalisé + même premier auteur). */
function dedupe(candidates: BookCandidate[]): BookCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = `${normalizeTitle(c.title)}|${normalizeTitle(c.authors[0] ?? '')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Panne du catalogue : renvoyée comme « aucun résultat », mais jamais gardée en cache. */
export class CatalogDown extends Error {}

async function googleThenOpenLibrary(
  google: (() => Promise<BookCandidate[]>) | null,
  openLibrary: () => Promise<BookCandidate[]>,
): Promise<BookCandidate[]> {
  if (google) {
    try {
      const results = await google();
      if (results.length > 0) return results;
    } catch (error) {
      console.warn(
        '[reading] Google Books indisponible, secours Open Library',
        error,
      );
    }
  }
  try {
    return await openLibrary();
  } catch (error) {
    console.warn('[reading] Open Library indisponible', error);
    throw new CatalogDown();
  }
}

/** Recherche libre (autocomplétion, ajout manuel). */
export async function searchBooks(
  query: string,
  locale: Locale,
): Promise<BookCandidate[]> {
  const q = query.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (q.length < 2) return [];
  const useGoogle = googleBooksEnabled();
  const key = `search:${useGoogle ? 'gb' : 'ol'}:${locale}:${q.toLowerCase()}`;
  const results = await cachedSearch(key, () =>
    googleThenOpenLibrary(
      useGoogle
        ? async () => {
            // Éditions dans la langue de l'utilisateur d'abord, complétées si besoin.
            const local = await searchGoogleBooks(q, {
              langRestrict: locale,
              maxResults: 10,
            });
            if (local.length >= 5) return local;
            const all = await searchGoogleBooks(q, { maxResults: 10 });
            return [...local, ...all];
          }
        : null,
      () => searchOpenLibrary({ q }),
    ),
  );
  return rank(dedupe(results), locale, q);
}

/** Recherche ciblée titre + auteur (vérification des recos, dump, import onboarding). */
async function searchByTitle(
  title: string,
  author: string | null,
  locale: Locale,
) {
  const useGoogle = googleBooksEnabled();
  const q = `intitle:${title}${author ? ` inauthor:${author}` : ''}`;
  const key = `title:${useGoogle ? 'gb' : 'ol'}:${locale}:${q.toLowerCase()}`;
  return cachedSearch(key, () =>
    googleThenOpenLibrary(
      useGoogle
        ? async () => {
            const local = await searchGoogleBooks(q, {
              langRestrict: locale,
              maxResults: 10,
            });
            if (local.length > 0) return local;
            return searchGoogleBooks(q, { maxResults: 10 });
          }
        : null,
      () => searchOpenLibrary({ title, author: author ?? undefined }),
    ),
  );
}

/** Meilleure édition correspondante : titre (seuil), auteur compatible, puis langue / couverture / pages. */
function pickCandidate(
  candidates: BookCandidate[],
  title: string,
  author: string | null,
  locale: Locale,
): BookCandidate | null {
  const matching = candidates.filter(
    (c) =>
      titleScore(title, c.title) >= MATCH_THRESHOLD &&
      authorMatches(author, c.authors),
  );
  if (matching.length === 0) return null;
  const bestScore = Math.max(
    ...matching.map((c) => titleScore(title, c.title)),
  );
  return (
    rank(
      matching.filter((c) => titleScore(title, c.title) === bestScore),
      locale,
    )[0] ?? null
  );
}

/** Ajoute (ou retrouve) une édition dans le catalogue partagé. */
export async function upsertBook(candidate: BookCandidate): Promise<Book> {
  const data = {
    title: candidate.title,
    authors: candidate.authors,
    isbn13: candidate.isbn13,
    coverUrl: candidate.coverUrl,
    pageCount: candidate.pageCount,
    language: candidate.language,
    publishedYear: candidate.publishedYear,
    description: candidate.description,
  };
  if (candidate.googleBooksId) {
    return prisma.book.upsert({
      where: { googleBooksId: candidate.googleBooksId },
      create: { ...data, googleBooksId: candidate.googleBooksId },
      update: {},
    });
  }
  if (candidate.openLibraryId) {
    return prisma.book.upsert({
      where: { openLibraryId: candidate.openLibraryId },
      create: { ...data, openLibraryId: candidate.openLibraryId },
      update: {},
    });
  }
  return prisma.book.create({ data });
}

/**
 * Retrouve un livre : catalogue local d'abord, puis recherche externe.
 * `create: true` : si introuvable partout, crée une fiche minimale (titre + auteur saisis).
 * `create: false` : renvoie null (vérification des recos : un titre introuvable est écarté).
 */
export async function resolveBook(
  query: { title: string; author?: string | null },
  options: { locale: Locale; create: boolean },
): Promise<Book | null> {
  const title = query.title.trim();
  const author = query.author?.trim() || null;
  if (!title) return null;

  // Catalogue local : même titre normalisé (le cas le plus fréquent après un premier ajout).
  const firstWord =
    normalizeTitle(title)
      .split(' ')
      .find((w) => w.length > 2) ?? title;
  // Seulement des fiches vérifiées (catalogue) ou les siennes : une fiche saisie à la main par
  // quelqu'un d'autre ne doit pas apparaître chez les autres.
  const userId = currentUserId();
  const local = await prisma.book.findMany({
    where: {
      title: { contains: firstWord, mode: 'insensitive' },
      OR: [
        { googleBooksId: { not: null } },
        { openLibraryId: { not: null } },
        ...(userId ? [{ userBooks: { some: { userId } } }] : []),
      ],
    },
    take: 30,
  });
  const localMatch = local
    .map((book) => ({ book, score: titleScore(title, book.title) }))
    .filter(
      ({ book, score }) => score >= 0.9 && authorMatches(author, book.authors),
    )
    .sort((a, b) => b.score - a.score)[0]?.book;
  if (localMatch) return localMatch;

  const candidate = pickCandidate(
    await searchByTitle(title, author, options.locale),
    title,
    author,
    options.locale,
  );
  if (candidate) return upsertBook(candidate);
  if (!options.create) return null;
  return prisma.book.create({
    data: { title, authors: author ? [author] : [] },
  });
}

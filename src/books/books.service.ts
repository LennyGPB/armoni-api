import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { env } from '../config/env.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Autocomplétion de livres : Google Books (clé serveur) puis Open Library en secours.
 * Résultats en cache 7 jours dans `BookSearchCache` (table partagée avec fluid-web,
 * même format de candidat).
 */

export type BookSuggestion = {
  key: string;
  title: string;
  author: string | null;
  cover: string | null;
};

const candidateSchema = z.object({
  googleBooksId: z.string().nullable(),
  openLibraryId: z.string().nullable(),
  title: z.string(),
  authors: z.array(z.string()),
  coverUrl: z.string().nullable(),
  pageCount: z.number().nullable(),
  language: z.string().nullable(),
  publishedYear: z.number().nullable(),
  isbn13: z.string().nullable(),
  description: z.string().nullable(),
});
type Candidate = z.infer<typeof candidateSchema>;

const TTL_MS = 7 * 24 * 60 * 60 * 1000;

const volumeSchema = z.object({
  id: z.string(),
  volumeInfo: z.object({
    title: z.string(),
    authors: z.array(z.string()).optional(),
    publishedDate: z.string().optional(),
    pageCount: z.number().optional(),
    language: z.string().optional(),
    imageLinks: z.object({ thumbnail: z.string().optional() }).optional(),
    industryIdentifiers: z
      .array(z.object({ type: z.string(), identifier: z.string() }))
      .optional(),
  }),
});

const docSchema = z.object({
  key: z.string(),
  title: z.string(),
  author_name: z.array(z.string()).optional(),
  cover_i: z.number().optional(),
  number_of_pages_median: z.number().optional(),
  first_publish_year: z.number().optional(),
  language: z.array(z.string()).optional(),
  isbn: z.array(z.string()).optional(),
});

const OL_LANGUAGES: Record<string, string> = {
  fre: 'fr',
  fra: 'fr',
  eng: 'en',
};

/** « Titre - long sous-titre marketing » → « Titre ». */
function cleanTitle(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  const [head, ...rest] = trimmed.split(' - ');
  return rest.join(' - ').length > 24 ? head.trim() : trimmed;
}

const yearOf = (date?: string) => {
  const match = date ? /^(\d{4})/.exec(date) : null;
  return match ? Number(match[1]) : null;
};

@Injectable()
export class BooksService {
  private readonly logger = new Logger(BooksService.name);

  constructor(private readonly prisma: PrismaService) {}

  async search(query: string, locale: 'fr' | 'en'): Promise<BookSuggestion[]> {
    const q = query.trim().replace(/\s+/g, ' ').slice(0, 120);
    if (q.length < 2) return [];
    const useGoogle = Boolean(env().GOOGLE_BOOKS_API_KEY);
    // Même clé de cache que fluid-web : les deux apps profitent des recherches de l'autre.
    const key = `search:${useGoogle ? 'gb' : 'ol'}:${locale}:${q.toLowerCase()}`;
    const results = await this.cached(key, async () => {
      if (useGoogle) {
        try {
          const local = await this.google(q, locale);
          const found =
            local.length >= 5 ? local : [...local, ...(await this.google(q))];
          if (found.length > 0) return found;
        } catch {
          this.logger.warn('Google Books indisponible, secours Open Library');
        }
      }
      try {
        return await this.openLibrary(q);
      } catch {
        // Panne : pas de résultat, et surtout rien en cache (sinon 7 jours de « rien trouvé »).
        this.logger.warn('Open Library indisponible');
        return null;
      }
    });

    // Langue de l'utilisateur et couverture d'abord, doublons retirés.
    const seen = new Set<string>();
    return results
      .map((candidate, index) => ({ candidate, index }))
      .sort(
        (a, b) =>
          score(b.candidate, locale) - score(a.candidate, locale) ||
          a.index - b.index,
      )
      .map(({ candidate }) => candidate)
      .filter((c) => {
        const id = `${c.title.toLowerCase()}|${(c.authors[0] ?? '').toLowerCase()}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .slice(0, 6)
      .map((book) => ({
        key:
          book.googleBooksId ??
          book.openLibraryId ??
          `${book.title}|${book.authors[0] ?? ''}`,
        title: book.title,
        author: book.authors[0] ?? null,
        cover: book.coverUrl,
      }));
  }

  private async cached(
    key: string,
    search: () => Promise<Candidate[] | null>,
  ): Promise<Candidate[]> {
    const hit = await this.prisma.bookSearchCache.findUnique({
      where: { key },
    });
    if (hit && hit.expiresAt > new Date()) {
      const parsed = z.array(candidateSchema).safeParse(hit.results);
      if (parsed.success) return parsed.data;
    }
    const results = await search();
    if (!results) return [];
    const data = {
      results: results as unknown as Prisma.InputJsonValue,
      expiresAt: new Date(Date.now() + TTL_MS),
    };
    await this.prisma.bookSearchCache.upsert({
      where: { key },
      create: { key, ...data },
      update: data,
    });
    return results;
  }

  private async google(q: string, langRestrict?: string): Promise<Candidate[]> {
    const params = new URLSearchParams({
      q,
      printType: 'books',
      maxResults: '10',
      key: env().GOOGLE_BOOKS_API_KEY,
    });
    if (langRestrict) params.set('langRestrict', langRestrict);
    const response = await fetch(
      `https://www.googleapis.com/books/v1/volumes?${params}`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (!response.ok) throw new Error(`Google Books ${response.status}`);
    const data = z
      .object({ items: z.array(z.unknown()).optional() })
      .parse(await response.json());
    return (data.items ?? []).flatMap((raw): Candidate[] => {
      const parsed = volumeSchema.safeParse(raw);
      if (!parsed.success) return [];
      const { id, volumeInfo: v } = parsed.data;
      const cover = v.imageLinks?.thumbnail
        ?.replace(/^http:\/\//, 'https://')
        .replace(/&edge=curl/g, '');
      return [
        {
          googleBooksId: id,
          openLibraryId: null,
          title: cleanTitle(v.title),
          authors: v.authors ?? [],
          coverUrl: cover ?? null,
          pageCount: v.pageCount && v.pageCount > 0 ? v.pageCount : null,
          language: v.language ?? null,
          publishedYear: yearOf(v.publishedDate),
          isbn13:
            v.industryIdentifiers?.find((i) => i.type === 'ISBN_13')
              ?.identifier ?? null,
          // Pas de résumé pour l'autocomplétion (fluid-web le complète à l'ajout).
          description: null,
        },
      ];
    });
  }

  private async openLibrary(q: string): Promise<Candidate[]> {
    const params = new URLSearchParams({
      q,
      fields:
        'key,title,author_name,cover_i,number_of_pages_median,first_publish_year,language,isbn',
      limit: '10',
    });
    const response = await fetch(
      `https://openlibrary.org/search.json?${params}`,
      {
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) throw new Error(`Open Library ${response.status}`);
    const data = z
      .object({ docs: z.array(z.unknown()).optional() })
      .parse(await response.json());
    return (data.docs ?? []).flatMap((raw): Candidate[] => {
      const parsed = docSchema.safeParse(raw);
      if (!parsed.success) return [];
      const d = parsed.data;
      return [
        {
          googleBooksId: null,
          openLibraryId: d.key.replace(/^\/works\//, ''),
          title: cleanTitle(d.title),
          authors: d.author_name ?? [],
          coverUrl: d.cover_i
            ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`
            : null,
          pageCount: d.number_of_pages_median ?? null,
          language:
            d.language?.map((code) => OL_LANGUAGES[code]).find(Boolean) ?? null,
          publishedYear: d.first_publish_year ?? null,
          isbn13: d.isbn?.find((isbn) => isbn.length === 13) ?? null,
          description: null,
        },
      ];
    });
  }
}

function score(c: Candidate, locale: string): number {
  return (
    (c.language === locale ? 4 : 0) +
    (c.coverUrl ? 2 : 0) +
    (c.pageCount ? 1 : 0)
  );
}

import { env } from '../../../config/env.js';
import { z } from 'zod';

import type { BookCandidate } from '../types.js';
import {
  cleanBookTitle,
  cleanDescription,
  cleanGoogleCover,
  yearOf,
} from './clean.js';

const volumeSchema = z.object({
  id: z.string(),
  volumeInfo: z.object({
    title: z.string(),
    authors: z.array(z.string()).optional(),
    publishedDate: z.string().optional(),
    pageCount: z.number().optional(),
    language: z.string().optional(),
    description: z.string().optional(),
    imageLinks: z.object({ thumbnail: z.string().optional() }).optional(),
    industryIdentifiers: z
      .array(z.object({ type: z.string(), identifier: z.string() }))
      .optional(),
  }),
});
const responseSchema = z.object({ items: z.array(z.unknown()).optional() });

let warned = false;

/** Clé présente ? Sans clé (dev), on avertit une fois et on passe par Open Library. */
export function googleBooksEnabled(): boolean {
  if (env().GOOGLE_BOOKS_API_KEY) return true;
  if (!warned) {
    console.warn(
      '[reading] GOOGLE_BOOKS_API_KEY absente : recherche via Open Library uniquement.',
    );
    warned = true;
  }
  return false;
}

/** Recherche Google Books (serveur uniquement : la clé ne quitte jamais le serveur). */
export async function searchGoogleBooks(
  q: string,
  options: { langRestrict?: string; maxResults?: number } = {},
): Promise<BookCandidate[]> {
  const params = new URLSearchParams({
    q,
    printType: 'books',
    maxResults: String(options.maxResults ?? 10),
    key: env().GOOGLE_BOOKS_API_KEY ?? '',
  });
  if (options.langRestrict) params.set('langRestrict', options.langRestrict);
  const response = await fetch(
    `https://www.googleapis.com/books/v1/volumes?${params}`,
    {
      signal: AbortSignal.timeout(6000),
    },
  );
  if (!response.ok) throw new Error(`Google Books ${response.status}`);
  const data = responseSchema.parse(await response.json());
  return (data.items ?? []).flatMap((raw): BookCandidate[] => {
    const parsed = volumeSchema.safeParse(raw);
    if (!parsed.success) return [];
    const { id, volumeInfo: v } = parsed.data;
    return [
      {
        googleBooksId: id,
        openLibraryId: null,
        title: cleanBookTitle(v.title),
        authors: v.authors ?? [],
        coverUrl: cleanGoogleCover(v.imageLinks?.thumbnail),
        pageCount: v.pageCount && v.pageCount > 0 ? v.pageCount : null,
        language: v.language ?? null,
        publishedYear: yearOf(v.publishedDate),
        isbn13:
          v.industryIdentifiers?.find((i) => i.type === 'ISBN_13')
            ?.identifier ?? null,
        description: cleanDescription(v.description)?.slice(0, 2000) ?? null,
      },
    ];
  });
}

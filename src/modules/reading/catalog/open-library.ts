import { z } from 'zod';

import type { BookCandidate } from '../types.js';
import { cleanBookTitle } from './clean.js';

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
const responseSchema = z.object({ docs: z.array(z.unknown()).optional() });

/** Codes Open Library (ISO 639-2) → codes courts. */
const LANGUAGES: Record<string, string> = { fre: 'fr', fra: 'fr', eng: 'en' };

/** Recherche Open Library : secours quand Google Books est indisponible ou sans résultat. */
export async function searchOpenLibrary(
  params: { q?: string; title?: string; author?: string },
  limit = 10,
): Promise<BookCandidate[]> {
  const search = new URLSearchParams({
    fields:
      'key,title,author_name,cover_i,number_of_pages_median,first_publish_year,language,isbn',
    limit: String(limit),
  });
  if (params.q) search.set('q', params.q);
  if (params.title) search.set('title', params.title);
  if (params.author) search.set('author', params.author);
  const response = await fetch(
    `https://openlibrary.org/search.json?${search}`,
    {
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) throw new Error(`Open Library ${response.status}`);
  const data = responseSchema.parse(await response.json());
  return (data.docs ?? []).flatMap((raw): BookCandidate[] => {
    const parsed = docSchema.safeParse(raw);
    if (!parsed.success) return [];
    const d = parsed.data;
    const language =
      d.language?.map((code) => LANGUAGES[code]).find(Boolean) ?? null;
    return [
      {
        googleBooksId: null,
        openLibraryId: d.key.replace(/^\/works\//, ''),
        title: cleanBookTitle(d.title),
        authors: d.author_name ?? [],
        coverUrl: d.cover_i
          ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`
          : null,
        pageCount: d.number_of_pages_median ?? null,
        language,
        publishedYear: d.first_publish_year ?? null,
        isbn13: d.isbn?.find((isbn) => isbn.length === 13) ?? null,
        description: null,
      },
    ];
  });
}

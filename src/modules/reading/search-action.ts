import { getLocale } from '../../rpc/next.js';
import { z } from 'zod';

import { auth } from '../../rpc/next.js';
import { allowRequest } from '../../common/rate-limit.js';

import { searchBooks } from './catalog/index.js';

export type CatalogSuggestion = {
  key: string;
  title: string;
  author: string | null;
  cover: string | null;
};

const querySchema = z.string().trim().min(2).max(120);

/**
 * Autocomplétion de livres (onboarding, ajout manuel) : passe par le catalogue serveur
 * (clé Google cachée, cache partagé). Limitée à 30 recherches par minute et par utilisateur.
 */
export async function searchCatalog(
  query: unknown,
): Promise<CatalogSuggestion[]> {
  const session = await auth();
  const userId = session?.user?.id;
  const parsed = querySchema.safeParse(query);
  if (!userId || !parsed.success) return [];
  if (!allowRequest(`book-search:${userId}`, 30, 60_000)) return [];

  const locale = await getLocale();
  const results = await searchBooks(parsed.data, locale === 'en' ? 'en' : 'fr');
  return results.slice(0, 6).map((book) => ({
    key:
      book.googleBooksId ??
      book.openLibraryId ??
      `${book.title}|${book.authors[0] ?? ''}`,
    title: book.title,
    author: book.authors[0] ?? null,
    cover: book.coverUrl,
  }));
}

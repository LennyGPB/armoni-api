import { z } from 'zod';

import type { Prisma } from '../../../generated/prisma/client.js';
import { prisma } from '../../../prisma/client.js';

import type { BookCandidate } from '../types.js';

const TTL_MS = 7 * 24 * 60 * 60 * 1000;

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

/** Résultats de recherche mis en cache 7 jours (en base : partagé entre instances serverless). */
export async function cachedSearch(
  key: string,
  search: () => Promise<BookCandidate[]>,
): Promise<BookCandidate[]> {
  const hit = await prisma.bookSearchCache.findUnique({ where: { key } });
  if (hit && hit.expiresAt > new Date()) {
    const parsed = z.array(candidateSchema).safeParse(hit.results);
    if (parsed.success) return parsed.data;
  }
  let results: BookCandidate[];
  try {
    results = await search();
  } catch {
    return []; // Catalogue en panne : rien en cache, la prochaine recherche réessaiera.
  }
  const data = {
    results: results as unknown as Prisma.InputJsonValue,
    expiresAt: new Date(Date.now() + TTL_MS),
  };
  // Ménage occasionnel des recherches périmées.
  if (Math.random() < 0.01)
    void prisma.bookSearchCache
      .deleteMany({ where: { expiresAt: { lt: new Date() } } })
      .catch(() => undefined);
  await prisma.bookSearchCache.upsert({
    where: { key },
    create: { key, ...data },
    update: data,
  });
  return results;
}

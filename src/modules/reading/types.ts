/** Types partagés du module Lecture (miroirs des enums Prisma, importables côté client). */
export const READING_STATUSES = [
  'TO_READ',
  'READING',
  'READ',
  'ABANDONED',
] as const;
export type ReadingStatusKey = (typeof READING_STATUSES)[number];

export const RECOMMENDATION_CATEGORIES = ['GOAL', 'WORK', 'PLEASURE'] as const;
export type RecommendationCategoryKey =
  (typeof RECOMMENDATION_CATEGORIES)[number];

export const NOTE_KINDS = ['QUOTE', 'THOUGHT'] as const;
export type BookNoteKindKey = (typeof NOTE_KINDS)[number];

/** Livre trouvé par une recherche (pas forcément encore dans le catalogue). */
export type BookCandidate = {
  googleBooksId: string | null;
  openLibraryId: string | null;
  title: string;
  authors: string[];
  coverUrl: string | null;
  pageCount: number | null;
  language: string | null;
  publishedYear: number | null;
  isbn13: string | null;
  description: string | null;
};

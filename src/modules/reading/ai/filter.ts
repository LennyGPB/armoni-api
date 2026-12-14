import type { RecommendationCategoryKey } from '../types.js';

/** Proposition de l'IA, une fois vérifiée dans le catalogue (`bookId`) ou écartée (`null`). */
export type VerifiedProposal = {
  category: RecommendationCategoryKey;
  reason: string;
  bookId: string | null;
};

export const RECO_CATEGORIES = ['GOAL', 'WORK', 'PLEASURE'] as const;
export const MIN_PER_CATEGORY = 2;
export const MAX_PER_CATEGORY = 4;

/**
 * Filtre des recos : écarte les titres introuvables, ceux déjà dans la bibliothèque ou déjà
 * refusés, et les doublons (même dans deux catégories). Au plus 4 par catégorie.
 * Renvoie aussi les catégories qui n'atteignent pas le minimum (à relancer une fois).
 */
export function filterRecommendations(
  proposals: readonly VerifiedProposal[],
  excludedBookIds: ReadonlySet<string>,
): {
  kept: (VerifiedProposal & { bookId: string })[];
  rejected: number;
  missing: RecommendationCategoryKey[];
} {
  const seen = new Set<string>();
  const kept: (VerifiedProposal & { bookId: string })[] = [];
  let rejected = 0;
  for (const proposal of proposals) {
    const { bookId } = proposal;
    const perCategory = kept.filter(
      (k) => k.category === proposal.category,
    ).length;
    if (
      !bookId ||
      excludedBookIds.has(bookId) ||
      seen.has(bookId) ||
      perCategory >= MAX_PER_CATEGORY
    ) {
      rejected += 1;
      continue;
    }
    seen.add(bookId);
    kept.push({ ...proposal, bookId });
  }
  const missing = RECO_CATEGORIES.filter(
    (category) =>
      kept.filter((k) => k.category === category).length < MIN_PER_CATEGORY,
  );
  return { kept, rejected, missing };
}

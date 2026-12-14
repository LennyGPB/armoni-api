import type { BriefContext, BriefSection } from '../types.js';
import { getHomeCardData } from './queries.js';

/**
 * Faits Lecture du brief : le livre en cours (progression, soirs restants),
 * sinon la meilleure reco active. Rien si la bibliothèque et les recos sont vides.
 */
export async function readingBriefSection(
  ctx: BriefContext,
): Promise<BriefSection | null> {
  const { current, readingCount, nextReco } = await getHomeCardData(ctx.userId);
  if (current) {
    return {
      module: 'READING',
      priority: 2,
      facts: {
        currentBook: current.title,
        currentBookId: current.id,
        author: current.author,
        progressPercent: current.progress,
        currentPage: current.progressPages,
        pageCount: current.pageCount,
        // Calculé ici : l'IA ne doit jamais faire elle-même une soustraction.
        pagesLeft:
          current.pageCount !== null && current.progressPages !== null
            ? Math.max(0, current.pageCount - current.progressPages)
            : null,
        eveningsLeft: current.eveningsLeft,
        booksInProgress: readingCount,
      },
    };
  }
  if (nextReco) {
    return {
      module: 'READING',
      priority: 1,
      facts: {
        suggestedBook: nextReco.book.title,
        suggestedBookId: nextReco.book.id,
        suggestedAuthor: nextReco.book.author,
      },
    };
  }
  return null;
}

import { z } from 'zod';

import { auth } from '../rpc/next.js';
import { loadBrainDataset } from '../brain/dataset.server.js';
import type { DocKind } from '../brain/dataset.js';
import { searchDocs } from '../brain/search.js';
import { getUserClock } from '../daily/clock.js';

const querySchema = z.string().trim().min(2).max(100);

export type BrainHit = {
  id: string;
  kind: DocKind;
  title: string;
  day: string | null;
  href: string | null;
};

/**
 * Recherche instantanée dans tout ce que l'utilisateur a confié, sans IA (donc sans quota) :
 * chaque mot de la saisie est cherché au début des mots, titres d'abord, puis par récence.
 */
export async function searchBrainAction(input: unknown): Promise<BrainHit[]> {
  const session = await auth();
  const userId = session?.user?.id;
  const parsed = querySchema.safeParse(input);
  if (!userId || !parsed.success) return [];

  const clock = await getUserClock(userId);
  const ds = await loadBrainDataset(clock);
  const terms = parsed.data.split(/\s+/).filter((word) => word.length >= 2);
  return searchDocs(ds.docs, terms, { limit: 6 }).map((doc) => ({
    id: doc.id,
    kind: doc.kind,
    title: doc.title,
    day: doc.day,
    href: doc.href,
  }));
}

import { generateText, Output } from 'ai';
import { z } from 'zod';

import { EN_LABELS } from '../../../ai/labels-en.js';
import { recordAiCall } from '../../../ai/calls.js';
import { aiModel } from '../../../ai/ai.js';
import { env } from '../../../config/env.js';
import { getUserContext } from '../../../ai/context.js';
import { classifyAiError } from '../../../ai/ai.js';
import { summarizeUsage, type AiUsage } from '../../../ai/ai.js';
import { prisma } from '../../../prisma/client.js';

import { resolveBook } from '../catalog/index.js';
import type { RecommendationCategoryKey } from '../types.js';
import {
  filterRecommendations,
  RECO_CATEGORIES,
  type VerifiedProposal,
} from './filter.js';

/**
 * Recommandations de livres : Claude propose ~12 livres (4 par catégorie), chacun vérifié dans le
 * catalogue (introuvable → écarté), sans doublon avec la bibliothèque ni avec les refus.
 * Moins de 2 recos valides dans une catégorie → une seule relance ciblée.
 */

const proposalSchema = z.object({
  title: z.string(),
  author: z.string(),
  category: z.enum(RECO_CATEGORIES),
  reason: z.string(),
});
const outputSchema = z.object({ recommendations: z.array(proposalSchema) });
type Proposal = z.infer<typeof proposalSchema>;

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;

export type RecommendResult = {
  batchId: string;
  created: number;
  proposed: number;
  rejected: number;
  costUsd: number;
};

function instructions(
  locale: 'fr' | 'en',
  tone: string,
  perCategory: string,
): string {
  return `You recommend books to a user of FLUID, a "second brain" app.

Return ${perCategory} real, published books in these categories:
- GOAL: helps them become who they want to become (their aspirations).
- WORK: useful for who they are now (job, situation).
- PLEASURE: fits their interests and the books they loved; novels welcome.

Rules:
- Only real books that exist, with the exact title and the main author's full name. Prefer well-known titles available in ${locale === 'fr' ? 'French' : 'English'}; give the title in that language when a translation exists.
- Never recommend a book from their library or from the excluded list.
- reason: 1 or 2 short sentences, personal and concrete (link to something precise in their profile), in ${LANGUAGE[locale]}, in this tone: ${tone}. No flattery, no generic praise.`;
}

async function propose(
  userId: string,
  prompt: string,
  system: string,
): Promise<{ proposals: Proposal[]; usage: AiUsage }> {
  const started = performance.now();
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: system,
      prompt,
      output: Output.object({ schema: outputSchema }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 4000,
      maxRetries: 1,
      timeout: 60_000,
    });
    const usage = summarizeUsage(
      result.response.modelId || env().AI_MODEL,
      result.totalUsage,
      performance.now() - started,
    );
    await recordAiCall({ userId, kind: 'READING_RECOMMEND', usage });
    return { proposals: result.output.recommendations, usage };
  } catch (error) {
    const aiError = classifyAiError(error);
    await recordAiCall({ userId, kind: 'READING_RECOMMEND', error: aiError });
    throw aiError;
  }
}

/** Vérifie chaque proposition dans le catalogue (en parallèle, par petits paquets). */
async function verify(
  proposals: Proposal[],
  locale: 'fr' | 'en',
): Promise<VerifiedProposal[]> {
  const verified: VerifiedProposal[] = [];
  for (let i = 0; i < proposals.length; i += 6) {
    const chunk = proposals.slice(i, i + 6);
    const books = await Promise.all(
      chunk.map((p) =>
        resolveBook(
          { title: p.title, author: p.author },
          { locale, create: false },
        ).catch(() => null),
      ),
    );
    chunk.forEach((p, index) =>
      verified.push({
        category: p.category,
        reason: p.reason.trim().slice(0, 400),
        bookId: books[index]?.id ?? null,
      }),
    );
  }
  return verified;
}

export async function generateRecommendations(
  userId: string,
): Promise<RecommendResult> {
  const context = await getUserContext(userId);
  const locale = context.locale;
  const tone = `${EN_LABELS.tone[context.tone].name} (${EN_LABELS.tone[context.tone].description})`;

  const [library, refused] = await Promise.all([
    prisma.userBook.findMany({
      where: { userId },
      select: {
        status: true,
        rating: true,
        book: { select: { id: true, title: true, authors: true } },
      },
    }),
    prisma.bookRecommendation.findMany({
      where: {
        userId,
        status: { in: ['DISMISSED', 'ALREADY_READ', 'ADDED', 'ACTIVE'] },
      },
      select: { bookId: true, book: { select: { title: true } } },
    }),
  ]);

  const describe = (status: string) =>
    library
      .filter((entry) => entry.status === status)
      .map(
        (entry) =>
          `${entry.book.title}${entry.book.authors[0] ? ` (${entry.book.authors[0]})` : ''}${entry.rating ? ` — rated ${entry.rating}/5` : ''}`,
      )
      .join('; ') || 'none';
  const excludedTitles =
    [...new Set(refused.map((r) => r.book.title))].join('; ') || 'none';
  const prompt = `User profile:
${context.profileText}

Library — read: ${describe('READ')}
Library — reading: ${describe('READING')}
Library — to read: ${describe('TO_READ')}
Library — abandoned: ${describe('ABANDONED')}
Excluded (already suggested or refused): ${excludedTitles}`;

  const excluded = new Set([
    ...library.map((entry) => entry.book.id),
    ...refused.map((r) => r.bookId),
  ]);

  const { proposals, usage } = await propose(
    userId,
    prompt,
    instructions(locale, tone, '12 (4 per category)'),
  );
  let cost = usage.costUsd ?? 0;
  let verified = await verify(proposals, locale);
  let { kept, rejected, missing } = filterRecommendations(verified, excluded);
  let proposed = proposals.length;

  // Une seule relance ciblée pour les catégories sous le minimum.
  if (missing.length > 0) {
    const retry = await propose(
      userId,
      `${prompt}\nAlso excluded (just proposed): ${proposals.map((p) => p.title).join('; ')}`,
      instructions(
        locale,
        tone,
        `4 books in each of these categories only: ${missing.join(', ')}`,
      ),
    );
    cost += retry.usage.costUsd ?? 0;
    proposed += retry.proposals.length;
    const retryVerified = await verify(
      retry.proposals.filter((p) => missing.includes(p.category)),
      locale,
    );
    verified = [...verified, ...retryVerified];
    ({ kept, rejected, missing } = filterRecommendations(verified, excluded));
    rejected += retry.proposals.length - retryVerified.length;
  }

  const batchId = `batch_${Date.now().toString(36)}`;
  if (kept.length > 0) {
    await prisma.bookRecommendation.createMany({
      data: kept.map((k) => ({
        userId,
        bookId: k.bookId,
        category: k.category as RecommendationCategoryKey,
        reason: k.reason,
        batchId,
      })),
    });
  }
  return {
    batchId,
    created: kept.length,
    proposed,
    rejected,
    costUsd: Math.round(cost * 1e6) / 1e6,
  };
}

/** Recos actives insuffisantes (< 3) : à régénérer automatiquement. */
export async function needsRecommendations(userId: string): Promise<boolean> {
  const active = await prisma.bookRecommendation.count({
    where: { userId, status: 'ACTIVE' },
  });
  return active < 3;
}

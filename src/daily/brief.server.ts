import { z } from 'zod';

import { Prisma } from '../generated/prisma/client.js';
import { recordAiCall } from '../ai/calls.js';
import { getUserContext } from '../ai/context.js';
import { writeFaithfulBrief } from '../brief/generate.js';
import { briefContentSchema, type BriefContent } from '../brief/schema.js';
import { allowRequest, tooMany } from '../common/rate-limit.js';
import { prisma } from '../prisma/client.js';

import type { UserClock } from './clock.js';
import { dayToDbDate, type LocalDay } from './day.js';
import { collectBriefFacts } from './facts.js';
import { briefFactsSchema, type BriefFacts } from './facts-schema.js';
import { findOrCreate, singleFlight } from './once.js';

/** Brief prêt à afficher. `content` null : texte de secours (sans IA) rendu par l'interface. */
export type BriefView = {
  id: string | null;
  day: LocalDay;
  facts: BriefFacts;
  content: BriefContent | null;
  readAt: Date | null;
  /** Heure de génération (null : brief de secours non enregistré). */
  generatedAt: Date | null;
};

/** Contenu enregistré : le texte de l'IA, ou le marqueur de secours (IA infidèle deux fois). */
const storedContentSchema = z.union([
  briefContentSchema,
  z.object({ fallback: z.literal(true) }),
]);

const isConflict = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

function toView(
  record: {
    id: string;
    facts: unknown;
    content: unknown;
    readAt: Date | null;
    generatedAt: Date;
  },
  day: LocalDay,
): BriefView | null {
  const facts = briefFactsSchema.safeParse(record.facts);
  const content = storedContentSchema.safeParse(record.content);
  if (!facts.success || !content.success) return null;
  return {
    id: record.id,
    day,
    facts: facts.data,
    content: 'fallback' in content.data ? null : content.data,
    readAt: record.readAt,
    generatedAt: record.generatedAt,
  };
}

/** Brief déjà généré pour ce jour local (sans rien générer). */
export async function findBrief(
  userId: string,
  day: LocalDay,
): Promise<BriefView | null> {
  const record = await prisma.brief.findUnique({
    where: { userId_date: { userId, date: dayToDbDate(day) } },
    select: {
      id: true,
      facts: true,
      content: true,
      readAt: true,
      generatedAt: true,
    },
  });
  return record ? toView(record, day) : null;
}

class AiUnavailable extends Error {
  constructor(readonly facts: BriefFacts) {
    super('ai_unavailable');
  }
}

const flight = singleFlight<BriefView>();

/**
 * Le brief du jour local : relu s'il existe, sinon généré (faits sans IA, puis rédaction).
 * Idempotent : un seul brief par jour, même si l'ouverture de l'app et le cron arrivent ensemble.
 * Si l'IA est indisponible, rien n'est enregistré (nouvel essai à la prochaine ouverture) et
 * le brief s'affiche avec les faits et un texte de secours.
 */
export function getOrCreateBrief(
  clock: UserClock,
  day: LocalDay = clock.today,
) {
  return flight(`${clock.userId}:${day}`, async () => {
    try {
      const { record } = await findOrCreate({
        find: () => findBrief(clock.userId, day),
        prepare: () => prepareBrief(clock, day),
        create: async (draft) => {
          const created = await prisma.brief.create({
            data: {
              userId: clock.userId,
              date: dayToDbDate(day),
              facts: draft.facts,
              content: draft.content ?? { fallback: true },
              aiCallId: draft.aiCallId,
            },
            select: {
              id: true,
              facts: true,
              content: true,
              readAt: true,
              generatedAt: true,
            },
          });
          const view = toView(created, day);
          if (!view) throw new Error('brief_invalid');
          return view;
        },
        isConflict,
      });
      return record;
    } catch (error) {
      if (error instanceof AiUnavailable)
        return {
          id: null,
          day,
          facts: error.facts,
          content: null,
          readAt: null,
          generatedAt: null,
        };
      throw error;
    }
  });
}

async function prepareBrief(clock: UserClock, day: LocalDay) {
  const [facts, context] = await Promise.all([
    collectBriefFacts(clock, day),
    getUserContext(clock.userId),
  ]);
  // L'IA vient d'échouer : brief de secours, sans la rappeler à chaque ouverture.
  if (tooMany(`brief-fail:${clock.userId}`, 2, 10 * 60_000))
    throw new AiUnavailable(facts);
  const result = await writeFaithfulBrief({
    facts,
    profileText: context.profileText,
    tone: context.tone,
    locale: context.locale,
  });
  let aiCallId: string | null = null;
  for (const attempt of result.attempts) {
    const id = await recordAiCall({
      userId: clock.userId,
      kind: 'BRIEF',
      usage: attempt.ok ? attempt.usage : undefined,
      error: attempt.ok ? undefined : attempt.error,
    });
    if (attempt.ok) aiCallId = id;
  }
  // Aucune réponse de l'IA (panne, crédits) : ne rien figer, réessayer plus tard.
  if (result.attempts.every((attempt) => !attempt.ok)) {
    allowRequest(`brief-fail:${clock.userId}`, 2, 10 * 60_000);
    throw new AiUnavailable(facts);
  }
  return { facts, content: result.content, aiCallId };
}

/** Brief affiché : on note la première lecture. */
export async function markBriefRead(
  userId: string,
  briefId: string,
): Promise<void> {
  await prisma.brief.updateMany({
    where: { id: briefId, userId, readAt: null },
    data: { readAt: new Date() },
  });
}

import { z } from 'zod';

import type { UserClock } from '../daily/clock.js';
import { dayBounds } from '../daily/day.js';
import { prisma } from '../prisma/client.js';

import type { BrainSource, ProposedInstruction } from './tools.js';
import { getAccess } from '../premium/access.js';
import { FREE_BRAIN_DAILY_LIMIT } from '../premium/plan.js';
import { env } from '../config/env.js';

/** Questions par jour (local). Abonné : seul reste le plafond d'appels IA (sécurité, voir ai/budget). */
export async function brainLimit(userId: string): Promise<number> {
  const { premium } = await getAccess(userId);
  return premium ? env().AI_USER_DAILY_LIMIT : FREE_BRAIN_DAILY_LIMIT;
}

export async function questionsToday(clock: UserClock): Promise<number> {
  const { start } = dayBounds(clock.today, clock.timeZone);
  return prisma.aiCall.count({
    where: {
      userId: clock.userId,
      kind: 'BRAIN',
      createdAt: { gte: start },
      // Une question restée sans réponse ne se décompte pas.
      error: null,
    },
  });
}

const sourcesSchema = z
  .array(
    z.object({
      ref: z.string(),
      kind: z.string(),
      title: z.string(),
      day: z.string().nullable(),
      href: z.string().nullable(),
    }),
  )
  .catch([]);
const actionsSchema = z.array(z.object({ instruction: z.string() })).catch([]);

export type BrainMessageView = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: BrainSource[];
  actions: ProposedInstruction[];
  createdAt: Date;
};

export async function listConversations(userId: string) {
  return prisma.brainConversation.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    take: 100,
    select: {
      id: true,
      title: true,
      updatedAt: true,
      _count: { select: { messages: true } },
    },
  });
}

export async function getConversation(userId: string, conversationId: string) {
  const conversation = await prisma.brainConversation.findFirst({
    where: { id: conversationId, userId },
    select: {
      id: true,
      title: true,
      messages: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          role: true,
          content: true,
          sources: true,
          actions: true,
          createdAt: true,
        },
      },
    },
  });
  if (!conversation) return null;
  return {
    id: conversation.id,
    title: conversation.title,
    messages: conversation.messages.map((message): BrainMessageView => ({
      id: message.id,
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: message.content,
      sources: sourcesSchema.parse(message.sources) as BrainSource[],
      actions: actionsSchema.parse(message.actions),
      createdAt: message.createdAt,
    })),
  };
}

/** Titre par défaut : le début de la première question. */
export function conversationTitle(question: string): string {
  const clean = question.replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57).trimEnd()}…` : clean;
}

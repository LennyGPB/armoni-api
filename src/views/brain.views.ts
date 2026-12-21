import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { z } from 'zod';

import { proposedActionsSchema } from '../dump/schemas.js';
import { CurrentUserId } from '../common/current-user.decorator.js';
import { loadBrainDataset } from '../brain/dataset.server.js';
import type { BrainDoc, DocKind } from '../brain/dataset.js';
import {
  brainLimit,
  getConversation,
  listConversations,
  questionsToday,
} from '../brain/service.js';
import { suggestionsFor } from '../brain/suggestions.js';
import { getUserClock } from '../daily/clock.js';
import { localTime } from '../daily/day.js';
import { prisma } from '../prisma/client.js';

const count = (docs: BrainDoc[], kinds: DocKind[]) =>
  docs.filter((doc) => kinds.includes(doc.kind)).length;

const idSchema = z.string().min(1).max(40);

/**
 * « Mon cerveau » : propositions, conversations, ce que le cerveau contient ; une conversation ;
 * l'historique des dumps. Questions : POST /brain/ask. Écritures : /rpc/brain/*, /rpc/brainSearch/*.
 */
@Controller('views')
export class BrainViews {
  @Get('brain')
  async page(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const [ds, used, limit, conversations] = await Promise.all([
      loadBrainDataset(clock),
      questionsToday(clock),
      brainLimit(userId),
      listConversations(userId),
    ]);
    const hour = Number(localTime(new Date(), clock.timeZone).slice(0, 2));
    return {
      suggestions: suggestionsFor(ds, hour).slice(0, 3),
      remaining: Math.max(0, limit - used),
      conversations: conversations.map((c) => ({
        id: c.id,
        title: c.title,
        updatedAt: c.updatedAt.toISOString(),
        messages: c._count.messages,
      })),
      memory: {
        dumps: count(ds.docs, ['dump']),
        notes: count(ds.docs, ['note', 'thought']),
        quotes: count(ds.docs, ['quote']),
      },
    };
  }

  @Get('brain/:conversationId')
  async conversation(
    @CurrentUserId() userId: string,
    @Param('conversationId', { schema: idSchema }) conversationId: string,
  ) {
    const [conversation, clock] = await Promise.all([
      getConversation(userId, conversationId),
      getUserClock(userId),
    ]);
    if (!conversation) throw new NotFoundException('not_found');
    const [used, limit] = await Promise.all([
      questionsToday(clock),
      brainLimit(userId),
    ]);
    return {
      id: conversation.id,
      title: conversation.title,
      messages: conversation.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        sources: m.sources,
        actions: m.actions,
      })),
      remaining: Math.max(0, limit - used),
    };
  }

  /** Les 50 derniers dumps : texte, statut, ce qui a été rangé. */
  @Get('dumps')
  async dumps(@CurrentUserId() userId: string) {
    const dumps = await prisma.dump.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        input: true,
        status: true,
        createdAt: true,
        proposedActions: true,
        items: {
          select: { id: true, title: true, module: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    return {
      dumps: dumps.map((dump) => {
        const proposed = proposedActionsSchema.safeParse(dump.proposedActions);
        return {
          id: dump.id,
          input: dump.input,
          status: dump.status,
          createdAt: dump.createdAt.toISOString(),
          proposed: proposed.success ? proposed.data.length : 0,
          items: dump.items,
        };
      }),
    };
  }
}

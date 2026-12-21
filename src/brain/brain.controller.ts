import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import type { Prisma } from '../generated/prisma/client.js';
import { classifyAiError } from '../ai/ai.js';
import { recordAiCall } from '../ai/calls.js';
import { getUserContext } from '../ai/context.js';
import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { localInstant } from '../daily/day.js';
import { prisma } from '../prisma/client.js';
import { loadBrainDataset } from './dataset.server.js';
import { runBrain } from './run.js';
import { brainLimit, conversationTitle, questionsToday } from './service.js';

const askSchema = z.strictObject({
  conversationId: z.string().min(1).max(40).nullable(),
  question: z.string().trim().min(1).max(1000),
});

const toJson = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

/**
 * « Demande à ton cerveau » (copie de fluid-web app/api/brain, sans flux) : la question est
 * enregistrée avant l'appel IA ; en cas d'échec elle est retirée (l'app la garde pour réessayer).
 * La réponse arrive d'un bloc.
 */
@Controller('brain')
export class BrainController {
  private readonly logger = new Logger('brain');

  @Post('ask')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async ask(
    @CurrentUserId() userId: string,
    @Body({ schema: askSchema }) body: z.infer<typeof askSchema>,
  ) {
    const clock = await getUserClock(userId);
    const [used, limit] = await Promise.all([
      questionsToday(clock),
      brainLimit(userId),
    ]);
    if (used >= limit)
      throw new HttpException('quota', HttpStatus.TOO_MANY_REQUESTS);

    const conversation = body.conversationId
      ? await prisma.brainConversation.findFirst({
          where: { id: body.conversationId, userId },
          select: { id: true },
        })
      : await prisma.brainConversation.create({
          data: { userId, title: conversationTitle(body.question) },
          select: { id: true },
        });
    if (!conversation) throw new NotFoundException('not_found');

    const history = await prisma.brainMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
      select: { role: true, content: true },
    });
    const asked = await prisma.brainMessage.create({
      select: { id: true },
      data: {
        conversationId: conversation.id,
        role: 'user',
        content: body.question,
      },
    });

    try {
      const [ds, context] = await Promise.all([
        loadBrainDataset(clock),
        getUserContext(userId, { timeZone: clock.timeZone }),
      ]);
      const weekday = new Intl.DateTimeFormat(clock.locale, {
        weekday: 'long',
        timeZone: clock.timeZone,
      }).format(localInstant(clock.today, '12:00', clock.timeZone));
      const answer = await runBrain({
        ds,
        tone: context.tone,
        profileText: context.profileText,
        weekday,
        history: history.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        })),
        question: body.question,
      });
      if (answer.unknownNumbers.length > 0)
        this.logger.warn(
          `nombres absents des outils : ${answer.unknownNumbers.length}`,
        );
      const aiCallId = await recordAiCall({
        userId,
        kind: 'BRAIN',
        usage: answer.usage,
      });
      const message = await prisma.brainMessage.create({
        data: {
          conversationId: conversation.id,
          role: 'assistant',
          content: answer.text,
          sources: toJson(answer.sources),
          actions: toJson(answer.actions),
          aiCallId,
        },
        select: { id: true },
      });
      await prisma.brainConversation.update({
        where: { id: conversation.id },
        data: { updatedAt: new Date() },
      });
      return {
        conversationId: conversation.id,
        message: {
          id: message.id,
          role: 'assistant' as const,
          content: answer.text,
          sources: answer.sources,
          actions: answer.actions,
        },
      };
    } catch (error) {
      const aiError = classifyAiError(error);
      this.logger.error(`échec : ${aiError.code}`);
      await recordAiCall({ userId, kind: 'BRAIN', error: aiError }).catch(
        () => null,
      );
      // L'app garde la question pour « Réessayer » : rien ne reste en double côté serveur.
      if (body.conversationId)
        await prisma.brainMessage.delete({ where: { id: asked.id } });
      else
        await prisma.brainConversation.delete({
          where: { id: conversation.id },
        });
      throw new HttpException(
        aiError.code,
        aiError.code === 'overloaded' || aiError.code === 'rate_limited'
          ? HttpStatus.SERVICE_UNAVAILABLE
          : HttpStatus.BAD_GATEWAY,
      );
    }
  }
}

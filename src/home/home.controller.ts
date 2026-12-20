import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { rememberTimeZone } from '../common/time-zone.js';
import {
  CheckinService,
  checkinSchema,
  type CheckinInput,
} from './checkin.service.js';
import { HomeService } from './home.service.js';
import { LinkService } from './link.service.js';

const idSchema = z.string().min(1).max(64);
const todayQuery = z.strictObject({ tz: z.string().max(64).optional() });
const statusSchema = z.strictObject({
  status: z.enum(['TODO', 'DONE', 'SKIPPED']),
});
const habitSchema = z.strictObject({ done: z.boolean() });
const answerSchema = z.strictObject({
  id: z.string().min(1).max(160),
  accepted: z.boolean(),
});
const linkSchema = z.strictObject({ dumpId: idSchema });

const invalid = () => new BadRequestException('invalid');

@Controller()
export class HomeController {
  constructor(
    private readonly home: HomeService,
    private readonly checkins: CheckinService,
    private readonly links: LinkService,
  ) {}

  /** Programme du jour (sans IA). `tz` : fuseau de l'appareil, retenu la première fois. */
  @Get('home')
  async today(
    @CurrentUserId() userId: string,
    @Query({ schema: todayQuery }) query: z.infer<typeof todayQuery>,
  ) {
    await rememberTimeZone(userId, query.tz);
    return this.home.today(userId);
  }

  /** Brief du jour : rédigé par l'IA une seule fois par jour (relu ensuite). */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Get('home/brief')
  brief(@CurrentUserId() userId: string) {
    return this.home.brief(userId);
  }

  @Post('home/brief/:id/read')
  @HttpCode(204)
  async read(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    await this.home.markBriefRead(userId, id);
  }

  /** Proposition du jour : acceptée (appliquée aussitôt) ou écartée. */
  @Post('home/link')
  @HttpCode(204)
  async link(
    @CurrentUserId() userId: string,
    @Body({ schema: answerSchema }) body: z.infer<typeof answerSchema>,
  ) {
    if (!(await this.links.answer(userId, body.id, body.accepted)))
      throw invalid();
  }

  @Post('tasks/:id/status')
  @HttpCode(204)
  async taskStatus(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: statusSchema }) body: z.infer<typeof statusSchema>,
  ) {
    if (!(await this.home.setTaskStatus(userId, id, body.status)))
      throw invalid();
  }

  @Post('tasks/:id/postpone')
  @HttpCode(204)
  async postpone(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    if (!(await this.home.postponeTask(userId, id))) throw invalid();
  }

  @Post('habits/:id/today')
  @HttpCode(204)
  async habit(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: habitSchema }) body: z.infer<typeof habitSchema>,
  ) {
    if (!(await this.home.toggleHabit(userId, id, body.done))) throw invalid();
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('checkin')
  @HttpCode(200)
  checkin(
    @CurrentUserId() userId: string,
    @Body({ schema: checkinSchema }) body: CheckinInput,
  ) {
    return this.checkins.complete(userId, body);
  }

  @Post('checkin/:id/dump')
  @HttpCode(204)
  async linkDump(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: linkSchema }) body: z.infer<typeof linkSchema>,
  ) {
    if (!(await this.checkins.linkDump(userId, id, body.dumpId)))
      throw invalid();
  }
}

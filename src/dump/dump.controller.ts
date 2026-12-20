import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { DumpService } from './dump.service.js';
import { MAX_ACTIONS, MAX_INPUT_LENGTH } from './schemas.js';
import { linkSchema, photoSchema } from './source.js';

const createSchema = z
  .strictObject({
    text: z.string().trim().max(MAX_INPUT_LENGTH).default(''),
    photo: photoSchema.optional(),
    link: linkSchema.optional(),
    timeZone: z.string().max(64).optional(),
  })
  .refine((body) => body.text || body.photo || body.link, { path: ['text'] });
/** Les actions sont revalidées en détail par le service (schéma partagé). */
const confirmSchema = z.strictObject({
  actions: z.array(z.unknown()).min(1).max(MAX_ACTIONS),
});
const checkSchema = z.strictObject({ action: z.unknown() });
const idSchema = z.string().min(1).max(64);

@Controller('dump')
export class DumpController {
  constructor(private readonly dumps: DumpService) {}

  /** Appel IA : limite stricte (en plus du plafond horaire par utilisateur). */
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post()
  @HttpCode(200)
  create(
    @CurrentUserId() userId: string,
    @Body({ schema: createSchema }) body: z.infer<typeof createSchema>,
  ) {
    const { timeZone, ...source } = body;
    return this.dumps.create(userId, source, timeZone);
  }

  /** Action corrigée → revalidée, résumé recalculé (pas d'appel IA). */
  @Post('check')
  @HttpCode(200)
  check(
    @CurrentUserId() userId: string,
    @Body({ schema: checkSchema }) body: z.infer<typeof checkSchema>,
  ) {
    return this.dumps.check(userId, body.action);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: confirmSchema }) body: z.infer<typeof confirmSchema>,
  ) {
    return this.dumps.confirm(userId, id, body.actions);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  async cancel(
    @CurrentUserId() userId: string,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    await this.dumps.cancel(userId, id);
  }
}

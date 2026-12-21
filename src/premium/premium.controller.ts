import { createHash, timingSafeEqual } from 'node:crypto';
import {
  BadGatewayException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Logger,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { Public } from '../common/public.decorator.js';
import { env } from '../config/env.js';
import { prisma } from '../prisma/client.js';
import { getAccess, premiumOn, syncPremium } from './access.js';
import { FREE_BRAIN_DAILY_LIMIT } from './plan.js';

const ids = z.array(z.string()).max(50).default([]);
const eventSchema = z.object({
  event: z.object({
    app_user_id: z.string().optional(),
    original_app_user_id: z.string().optional(),
    aliases: ids,
    transferred_from: ids,
    transferred_to: ids,
  }),
});

const digest = (value: string) => createHash('sha256').update(value).digest();

@Controller()
export class PremiumController {
  private readonly logger = new Logger('premium');

  /** `on` : les abonnements sont en service (sinon l'app n'affiche rien). */
  @Get('me/premium')
  async mine(@CurrentUserId() userId: string) {
    const { premium, locked } = await getAccess(userId);
    return {
      on: premiumOn(),
      premium,
      locked: [...locked],
      brainDaily: FREE_BRAIN_DAILY_LIMIT,
    };
  }

  /** Après un achat ou une restauration : l'app n'est jamais crue sur parole. */
  @Post('me/premium/sync')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async sync(@CurrentUserId() userId: string) {
    if (premiumOn())
      try {
        await syncPremium(userId);
      } catch (error) {
        this.logger.error(`synchronisation impossible (${String(error)})`);
        throw new BadGatewayException('store');
      }
    return this.mine(userId);
  }

  /**
   * Renouvellement, fin, remboursement… RevenueCat prévient ; on relit l'abonnement au lieu de
   * croire le message. Une erreur ici fait réessayer RevenueCat.
   */
  @Public()
  @Post('webhooks/revenuecat')
  @HttpCode(200)
  async webhook(
    @Headers('authorization') authorization: string | undefined,
    @Body({ schema: eventSchema }) { event }: z.output<typeof eventSchema>,
  ) {
    const secret = env().REVENUECAT_WEBHOOK_SECRET;
    if (
      !secret ||
      !premiumOn() ||
      !timingSafeEqual(digest(authorization ?? ''), digest(secret))
    )
      throw new UnauthorizedException();
    const users = await prisma.user.findMany({
      where: {
        id: {
          in: [
            event.app_user_id,
            event.original_app_user_id,
            ...event.aliases,
            ...event.transferred_from,
            ...event.transferred_to,
          ].filter((id) => id !== undefined),
        },
      },
      select: { id: true },
    });
    try {
      await Promise.all(users.map(({ id }) => syncPremium(id)));
    } catch (error) {
      this.logger.error(`annonce non traitée (${String(error)})`);
      throw new BadGatewayException('store');
    }
    return { ok: true };
  }
}

import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { AiError } from '../ai/ai.js';
import { CurrentUserId } from '../common/current-user.decorator.js';
import { leaveHousehold } from '../modules/food/share.js';
import { MODULE_KEYS, type ModuleKey } from '../modules/registry.js';
import { AI_STATUS } from '../onboarding/onboarding.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { translateStoredTexts } from './translate.js';

const moduleKeySchema = z.enum(MODULE_KEYS);
const toggleSchema = z.strictObject({ enabled: z.boolean() });
const preferencesSchema = z
  .strictObject({
    locale: z.enum(['fr', 'en']).optional(),
    theme: z.enum(['system', 'light', 'dark']).optional(),
  })
  .refine((body) => body.locale !== undefined || body.theme !== undefined);

@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

  /** L'utilisateur connecté : jamais le hash du mot de passe, seulement ce que l'app affiche. */
  @Get()
  async me(@CurrentUserId() userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        image: true,
        locale: true,
        theme: true,
        timeZone: true,
        onboardedAt: true,
      },
    });
    if (!user) throw new NotFoundException();
    const { onboardedAt, ...rest } = user;
    return { ...rest, onboarded: onboardedAt !== null };
  }

  /** Préférences d'affichage : langue (textes de l'IA, résumés) et thème clair / sombre. */
  @Patch()
  @HttpCode(204)
  async preferences(
    @CurrentUserId() userId: string,
    @Body({ schema: preferencesSchema })
    body: z.infer<typeof preferencesSchema>,
  ) {
    await this.prisma.user.update({ where: { id: userId }, data: body });
  }

  /**
   * Suppression définitive du compte : tout ce qui appartient à l'utilisateur part en cascade,
   * sessions comprises (app et web). Les appels IA restent, anonymes (coûts, sans contenu).
   */
  @Delete()
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async remove(@CurrentUserId() userId: string) {
    await this.prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { email: true },
        });
        if (!user) return;
        if (user.email)
          await tx.verificationToken.deleteMany({
            where: { identifier: user.email },
          });
        // À deux : l'autre garde les repas et la liste de courses.
        await leaveHousehold(tx, userId);
        // Sans lien vers User dans le schéma : pas de cascade.
        await tx.budgetSummary.deleteMany({ where: { userId } });
        await tx.user.delete({ where: { id: userId } });
      },
      { timeout: 15_000 },
    );
  }

  /** Après un changement de langue : traduit les textes déjà écrits (habitudes, portrait, quêtes…). */
  @Post('translate')
  @HttpCode(200)
  @Throttle({ default: { limit: 4, ttl: 60_000 } })
  async translate(@CurrentUserId() userId: string) {
    try {
      return { translated: await translateStoredTexts(userId) };
    } catch (error) {
      if (error instanceof AiError)
        throw new HttpException(error.code, AI_STATUS[error.code]);
      throw error;
    }
  }

  /** Active / désactive un module (ex. proposé par le dump). Au moins un module reste actif. */
  @Put('modules/:key')
  @HttpCode(204)
  async toggleModule(
    @CurrentUserId() userId: string,
    @Param('key', { schema: moduleKeySchema }) key: ModuleKey,
    @Body({ schema: toggleSchema }) body: z.infer<typeof toggleSchema>,
  ) {
    if (!body.enabled) {
      const others = await this.prisma.userModule.count({
        where: { userId, enabled: true, key: { not: key } },
      });
      if (others === 0) throw new ConflictException('last_module');
    }
    await this.prisma.userModule.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, key, enabled: body.enabled },
      update: { enabled: body.enabled },
    });
  }
}

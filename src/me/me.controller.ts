import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Put,
} from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { MODULE_KEYS, type ModuleKey } from '../modules/registry.js';
import { PrismaService } from '../prisma/prisma.service.js';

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

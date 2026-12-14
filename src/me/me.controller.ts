import { Controller, Get, NotFoundException } from '@nestjs/common';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';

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
}

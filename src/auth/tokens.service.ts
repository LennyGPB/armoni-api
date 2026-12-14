import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service.js';

const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_MS = 60 * 24 * 3600 * 1000;
/** Préfixe des sessions mobiles dans la table Session (partagée avec fluid-web). */
const PREFIX = 'mobile:';

export type TokenPair = {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
};

function digest(token: string) {
  return PREFIX + createHash('sha256').update(token).digest('base64url');
}

/**
 * Jetons : accès JWT court (15 min, HS256) + refresh opaque (60 jours), stocké HACHÉ en base
 * et à usage unique (rotation à chaque rafraîchissement).
 */
@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async issue(userId: string): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.session.create({
      data: {
        userId,
        sessionToken: digest(refreshToken),
        expires: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });
    const accessToken = await this.jwt.signAsync(
      { sub: userId, typ: 'access' },
      { expiresIn: ACCESS_TTL_S },
    );
    return { accessToken, expiresIn: ACCESS_TTL_S, refreshToken };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    // Suppression atomique : un même jeton ne peut servir qu'une fois, même en parallèle.
    const sessionToken = digest(refreshToken);
    const session = await this.prisma.session.findUnique({
      where: { sessionToken },
    });
    const deleted = await this.prisma.session.deleteMany({
      where: { sessionToken },
    });
    if (!session || deleted.count === 0 || session.expires < new Date()) {
      throw new UnauthorizedException('invalid_refresh_token');
    }
    return this.issue(session.userId);
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.prisma.session.deleteMany({
      where: { sessionToken: digest(refreshToken) },
    });
  }

  /** Déconnexion de tous les appareils mobiles. */
  async revokeAll(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({
      where: { userId, sessionToken: { startsWith: PREFIX } },
    });
  }
}

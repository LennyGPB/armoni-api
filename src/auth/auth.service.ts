import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { dummyHash, hashPassword, verifyPassword } from '../common/password.js';
import { allowRequest, tooMany } from '../common/rate-limit.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SignInDto, SignUpDto } from './auth.schemas.js';
import type { VerifiedIdentity } from './identity.verifiers.js';
import { TokensService, type TokenPair } from './tokens.service.js';

const isTimeZone = (value: string | undefined): value is string => {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
  ) {}

  async signUp(dto: SignUpDto): Promise<TokenPair> {
    const passwordHash = await hashPassword(dto.password);
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: {
        id: true,
        emailVerified: true,
        passwordHash: true,
        _count: { select: { accounts: true } },
      },
    });
    // Compte déjà là (mot de passe, Google, Apple ou lien magique ouvert) : on ne pose pas de mot de passe dessus.
    if (
      existing &&
      (existing.passwordHash ||
        existing.emailVerified ||
        existing._count.accounts > 0)
    ) {
      throw new ConflictException('email_taken');
    }
    try {
      const user = existing
        ? await this.prisma.user.update({
            where: { id: existing.id },
            data: { passwordHash },
            select: { id: true },
          })
        : await this.prisma.user.create({
            data: {
              email: dto.email,
              passwordHash,
              name: dto.name,
              locale: dto.locale ?? 'fr',
              timeZone: isTimeZone(dto.timeZone) ? dto.timeZone : null,
            },
            select: { id: true },
          });
      return this.tokens.issue(user.id);
    } catch (error) {
      // Deux inscriptions simultanées avec le même email.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('email_taken');
      }
      throw error;
    }
  }

  async signIn(dto: SignInDto): Promise<TokenPair> {
    // Essais ratés limités par compte aussi (attaque répartie sur plusieurs adresses IP).
    const failures = `sign-in:${dto.email.trim().toLowerCase()}`;
    if (tooMany(failures, 10, 15 * 60_000))
      throw new HttpException('rate_limited', HttpStatus.TOO_MANY_REQUESTS);
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, passwordHash: true },
    });
    // Même coût que l'email existe ou non : on ne révèle pas les comptes.
    const ok = await verifyPassword(
      dto.password,
      user?.passwordHash ?? (await dummyHash()),
    );
    if (!user?.passwordHash || !ok) {
      allowRequest(failures, 10, 15 * 60_000);
      throw new UnauthorizedException('invalid_credentials');
    }
    return this.tokens.issue(user.id);
  }

  /** Connexion Google / Apple : compte lié, sinon rattaché par email vérifié, sinon créé. */
  async signInWithIdentity(
    provider: 'google' | 'apple',
    identity: VerifiedIdentity,
    name?: string,
  ) {
    if (!identity.emailVerified)
      throw new UnauthorizedException('email_not_verified');

    const linked = await this.prisma.account.findUnique({
      where: {
        provider_providerAccountId: {
          provider,
          providerAccountId: identity.subject,
        },
      },
      select: { userId: true },
    });
    if (linked) return this.tokens.issue(linked.userId);

    const userId = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email: identity.email },
        select: { id: true, emailVerified: true },
      });
      let id: string;
      if (existing) {
        // Email jamais confirmé : un mot de passe a pu être posé par quelqu'un d'autre
        // (pré-détournement de compte). Le vrai titulaire arrive : on l'efface.
        if (!existing.emailVerified) {
          await tx.user.update({
            where: { id: existing.id },
            data: { emailVerified: new Date(), passwordHash: null },
          });
          // Ses sessions aussi : sinon il resterait connecté au compte.
          await tx.session.deleteMany({ where: { userId: existing.id } });
        }
        id = existing.id;
      } else {
        const created = await tx.user.create({
          data: {
            email: identity.email,
            emailVerified: new Date(),
            name: name ?? identity.name,
            image: identity.image,
          },
          select: { id: true },
        });
        id = created.id;
      }
      await tx.account.create({
        data: {
          userId: id,
          type: 'oidc',
          provider,
          providerAccountId: identity.subject,
        },
      });
      return id;
    });
    return this.tokens.issue(userId);
  }
}

import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { Public } from '../common/public.decorator.js';
import {
  idTokenSchema,
  refreshSchema,
  signInSchema,
  signUpSchema,
  type IdTokenDto,
  type RefreshDto,
  type SignInDto,
  type SignUpDto,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import { AppleVerifier, GoogleVerifier } from './identity.verifiers.js';
import { TokensService } from './tokens.service.js';

/** Routes sensibles : limite stricte par IP (10 / minute) en plus de la limite globale. */
const STRICT = { default: { limit: 10, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokensService,
    private readonly google: GoogleVerifier,
    private readonly apple: AppleVerifier,
  ) {}

  @Public()
  @Throttle(STRICT)
  @Post('sign-up')
  signUp(@Body({ schema: signUpSchema }) body: SignUpDto) {
    return this.auth.signUp(body);
  }

  @Public()
  @Throttle(STRICT)
  @Post('sign-in')
  @HttpCode(200)
  signIn(@Body({ schema: signInSchema }) body: SignInDto) {
    return this.auth.signIn(body);
  }

  @Public()
  @Throttle(STRICT)
  @Post('google')
  @HttpCode(200)
  async withGoogle(@Body({ schema: idTokenSchema }) body: IdTokenDto) {
    return this.auth.signInWithIdentity(
      'google',
      await this.google.verify(body.idToken),
      body.name,
    );
  }

  @Public()
  @Throttle(STRICT)
  @Post('apple')
  @HttpCode(200)
  async withApple(@Body({ schema: idTokenSchema }) body: IdTokenDto) {
    return this.auth.signInWithIdentity(
      'apple',
      await this.apple.verify(body.idToken),
      body.name,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body({ schema: refreshSchema }) body: RefreshDto) {
    return this.tokens.refresh(body.refreshToken);
  }

  /** Déconnexion de cet appareil (même réponse si le jeton est inconnu). */
  @Public()
  @Post('sign-out')
  @HttpCode(204)
  async signOut(@Body({ schema: refreshSchema }) body: RefreshDto) {
    await this.tokens.revoke(body.refreshToken);
  }

  @Post('sign-out-all')
  @HttpCode(204)
  async signOutAll(@CurrentUserId() userId: string) {
    await this.tokens.revokeAll(userId);
  }
}

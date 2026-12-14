import {
  Injectable,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { createRemoteJWKSet, jwtVerify } from 'jose';

import { env } from '../config/env.js';

export type VerifiedIdentity = {
  subject: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  image?: string;
};

/** Vérifie un jeton d'identité Google (signature, audience, expiration). */
@Injectable()
export class GoogleVerifier {
  private readonly client = new OAuth2Client();

  async verify(idToken: string): Promise<VerifiedIdentity> {
    const audience = env().GOOGLE_CLIENT_IDS;
    if (audience.length === 0)
      throw new NotImplementedException('google_not_configured');
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience });
      const payload = ticket.getPayload();
      if (!payload?.sub || !payload.email) throw new Error('payload incomplet');
      return {
        subject: payload.sub,
        email: payload.email.toLowerCase(),
        emailVerified: payload.email_verified === true,
        name: payload.name,
        image: payload.picture,
      };
    } catch {
      throw new UnauthorizedException('invalid_id_token');
    }
  }
}

const APPLE_JWKS = createRemoteJWKSet(
  new URL('https://appleid.apple.com/auth/keys'),
);

/**
 * Vérifie un jeton « Se connecter avec Apple ».
 * Tant que APPLE_BUNDLE_ID n'est pas configuré, la connexion Apple répond 501 (bouton présent dans l'app).
 */
@Injectable()
export class AppleVerifier {
  async verify(idToken: string): Promise<VerifiedIdentity> {
    const audience = env().APPLE_BUNDLE_ID;
    if (!audience) throw new NotImplementedException('apple_not_configured');
    try {
      const { payload } = await jwtVerify(idToken, APPLE_JWKS, {
        issuer: 'https://appleid.apple.com',
        audience,
        algorithms: ['RS256'],
      });
      const email =
        typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
      if (!payload.sub || !email) throw new Error('payload incomplet');
      const verified =
        payload.email_verified === true || payload.email_verified === 'true';
      return { subject: payload.sub, email, emailVerified: verified };
    } catch {
      throw new UnauthorizedException('invalid_id_token');
    }
  }
}

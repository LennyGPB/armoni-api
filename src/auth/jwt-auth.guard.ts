import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';

import { IS_PUBLIC } from '../common/public.decorator.js';
import type { AuthedRequest } from '../common/current-user.decorator.js';

/**
 * Guard global : toute route exige un jeton d'accès valide (Bearer), sauf `@Public()`.
 * Le jeton ne contient que l'id (`sub`) : aucun droit n'est lu depuis le jeton.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer '))
      throw new UnauthorizedException('missing_token');
    try {
      const { sub, typ } = await this.jwt.verifyAsync<{
        sub?: string;
        typ?: string;
      }>(header.slice(7), {
        algorithms: ['HS256'],
      });
      if (!sub || typ !== 'access') throw new Error('bad claims');
      request.user = { id: sub };
      return true;
    } catch {
      throw new UnauthorizedException('invalid_token');
    }
  }
}

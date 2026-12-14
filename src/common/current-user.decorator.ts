import {
  createParamDecorator,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

/** Identité posée par JwtAuthGuard : seulement l'id, le reste est relu en base. */
export type AuthUser = { id: string };

export type AuthedRequest = Request & { user?: AuthUser };

/** Id de l'utilisateur connecté (garanti par le guard global). */
export const CurrentUserId = createParamDecorator(
  (_: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    if (!request.user) throw new UnauthorizedException();
    return request.user.id;
  },
);

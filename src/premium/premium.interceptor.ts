import {
  HttpException,
  HttpStatus,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Observable } from 'rxjs';

import type { AuthedRequest } from '../common/current-user.decorator.js';
import { getAccess, premiumOn } from './access.js';
import { moduleOfPath } from './plan.js';

export const premiumRequired = () =>
  new HttpException('premium', HttpStatus.PAYMENT_REQUIRED);

/** Les routes d'un module verrouillé répondent 402 « premium ». */
@Injectable()
export class PremiumInterceptor implements NestInterceptor {
  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const request = context
      .switchToHttp()
      .getRequest<Partial<AuthedRequest> & { path: string }>();
    const key = premiumOn() && request.user && moduleOfPath(request.path);
    if (key && request.user) {
      const { locked } = await getAccess(request.user.id);
      if (locked.has(key)) throw premiumRequired();
    }
    return next.handle();
  }
}

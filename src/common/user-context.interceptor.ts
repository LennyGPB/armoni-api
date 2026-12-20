import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';

import { runWithUser } from '../rpc/next.js';
import type { AuthedRequest } from './current-user.decorator.js';

/** L'utilisateur du jeton suit toute la requête (plafond IA, catalogue de livres). */
@Injectable()
export class UserContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const user = context
      .switchToHttp()
      .getRequest<Partial<AuthedRequest>>().user;
    if (!user) return next.handle();
    return new Observable((subscriber) =>
      runWithUser(user.id, () => next.handle().subscribe(subscriber)),
    );
  }
}

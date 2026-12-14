import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { allowRequest } from '../common/rate-limit.js';
import { runAsUser } from './next.js';
import { AI_ACTIONS, RPC_ACTIONS } from './rpc.registry.js';

const nameSchema = z.string().regex(/^[a-zA-Z]{1,40}$/);
const bodySchema = z.strictObject({
  args: z.array(z.unknown()).max(4).default([]),
});

@Controller('rpc')
export class RpcController {
  /** Appelle une action de module avec l'utilisateur du jeton. Réponse : le retour de l'action. */
  @Post(':namespace/:action')
  @HttpCode(200)
  async call(
    @CurrentUserId() userId: string,
    @Param('namespace', { schema: nameSchema }) namespace: string,
    @Param('action', { schema: nameSchema }) action: string,
    @Body({ schema: bodySchema }) body: z.output<typeof bodySchema>,
  ): Promise<{ result: unknown }> {
    const fn = Object.hasOwn(RPC_ACTIONS, namespace)
      ? Object.hasOwn(RPC_ACTIONS[namespace], action)
        ? RPC_ACTIONS[namespace][action]
        : undefined
      : undefined;
    if (!fn) throw new NotFoundException('not_found');
    const key = `${namespace}.${action}`;
    if (AI_ACTIONS.has(key) && !allowRequest(`ai:${userId}`, 10, 60_000))
      throw new HttpException('rate_limited', 429);
    const result = await runAsUser(userId, () => fn(...body.args));
    // `undefined` n'existe pas en JSON : l'app reçoit toujours { result }.
    return { result: result ?? null };
  }
}

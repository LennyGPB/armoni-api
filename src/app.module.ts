import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AuthModule } from './auth/auth.module.js';
import { env } from './config/env.js';
import { HealthController } from './health/health.controller.js';
import { MeController } from './me/me.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    // Limite globale par IP ; les routes sensibles (auth, IA) ont leur propre limite plus stricte.
    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'default', ttl: 60_000, limit: env().THROTTLE_LIMIT },
      ],
    }),
    PrismaModule,
    AuthModule,
  ],
  controllers: [MeController, HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}

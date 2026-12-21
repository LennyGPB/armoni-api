import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AuthModule } from './auth/auth.module.js';
import { BooksController } from './books/books.controller.js';
import { BooksService } from './books/books.service.js';
import { env } from './config/env.js';
import { BrainModule } from './brain/brain.module.js';
import { UserContextInterceptor } from './common/user-context.interceptor.js';
import { BudgetModule } from './budget/budget.module.js';
import { DumpModule } from './dump/dump.module.js';
import { HomeModule } from './home/home.module.js';
import { RpcModule } from './rpc/rpc.module.js';
import { ViewsModule } from './views/views.module.js';
import { HealthController } from './health/health.controller.js';
import { MeController } from './me/me.controller.js';
import { OnboardingModule } from './onboarding/onboarding.module.js';
import { PremiumController } from './premium/premium.controller.js';
import { PremiumInterceptor } from './premium/premium.interceptor.js';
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
    OnboardingModule,
    DumpModule,
    BrainModule,
    BudgetModule,
    HomeModule,
    RpcModule,
    ViewsModule,
  ],
  controllers: [
    MeController,
    HealthController,
    BooksController,
    PremiumController,
  ],
  providers: [
    BooksService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: UserContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: PremiumInterceptor },
  ],
})
export class AppModule {}

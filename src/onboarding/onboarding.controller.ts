import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { OnboardingService } from './onboarding.service.js';

/**
 * DTO : enveloppe stricte ; `data` est validé par le schéma propre à l'étape (service).
 * La taille totale est déjà bornée par la limite du body (64 ko).
 */
const stepSchema = z.strictObject({
  step: z.string().max(40),
  data: z.unknown(),
  nextStep: z.string().max(40),
});
const gotoSchema = z.strictObject({ step: z.string().max(40) });
const finishSchema = z.strictObject({
  keptHabits: z.array(z.string().trim().min(1).max(80)).max(5),
});

@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get()
  state(@CurrentUserId() userId: string) {
    return this.onboarding.state(userId);
  }

  @Post('step')
  @HttpCode(204)
  async step(
    @CurrentUserId() userId: string,
    @Body({ schema: stepSchema }) body: z.infer<typeof stepSchema>,
  ) {
    await this.onboarding.saveStep(userId, body.step, body.data, body.nextStep);
  }

  @Post('goto')
  @HttpCode(204)
  async goTo(
    @CurrentUserId() userId: string,
    @Body({ schema: gotoSchema }) body: z.infer<typeof gotoSchema>,
  ) {
    await this.onboarding.goTo(userId, body.step);
  }

  /** Appel IA : limite stricte (en plus du plafond journalier par utilisateur). */
  @Throttle({ default: { limit: 4, ttl: 60_000 } })
  @Post('generate')
  @HttpCode(200)
  generate(@CurrentUserId() userId: string) {
    return this.onboarding.generate(userId);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('finish')
  @HttpCode(204)
  async finish(
    @CurrentUserId() userId: string,
    @Body({ schema: finishSchema }) body: z.infer<typeof finishSchema>,
  ) {
    await this.onboarding.finish(userId, body.keptHabits);
  }
}

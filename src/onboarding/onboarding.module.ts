import { Module } from '@nestjs/common';

import { OnboardingController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';
import { PortraitService } from './portrait.service.js';
import { ProfileService } from './profile.service.js';

@Module({
  controllers: [OnboardingController],
  providers: [OnboardingService, ProfileService, PortraitService],
  exports: [ProfileService],
})
export class OnboardingModule {}

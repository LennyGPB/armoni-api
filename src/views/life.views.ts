import { Controller, Get } from '@nestjs/common';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { getCouple } from '../modules/couple/service.js';
import { getMental } from '../modules/mental/service.js';
import { moduleSettings } from '../modules/owner.js';
import { getPets } from '../modules/pets/service.js';
import { getSleep } from '../modules/sleep/service.js';

/** Lectures des modules Mental, Sommeil, Animaux et Couple. */
@Controller('views')
export class LifeViews {
  @Get('mental')
  async mental(@CurrentUserId() userId: string) {
    return getMental(await getUserClock(userId));
  }

  @Get('sleep')
  async sleep(@CurrentUserId() userId: string) {
    return getSleep(await getUserClock(userId));
  }

  /** `first` : ce qui a été dit à l'onboarding, pour préremplir le premier animal. */
  @Get('pets')
  async pets(@CurrentUserId() userId: string) {
    const { today } = await getUserClock(userId);
    const [pets, settings] = await Promise.all([
      getPets(userId, today),
      moduleSettings(userId, 'PETS'),
    ]);
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    return {
      today,
      pets,
      first: { name: text(settings.petName), species: text(settings.species) },
    };
  }

  @Get('couple')
  async couple(@CurrentUserId() userId: string) {
    return getCouple(userId, (await getUserClock(userId)).today);
  }
}

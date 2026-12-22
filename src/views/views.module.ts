import { Module } from '@nestjs/common';

import { BrainViews } from './brain.views.js';
import { BudgetViews } from './budget.views.js';
import { CardsViews } from './cards.views.js';
import { LifeViews } from './life.views.js';
import { FoodViews } from './food.views.js';
import { ProfileViews } from './profile.views.js';
import { ProgressViews } from './progress.views.js';
import { ReadingViews } from './reading.views.js';
import { RecapViews } from './recap.views.js';
import { RemindersViews } from './reminders.views.js';
import { ReviewViews } from './review.views.js';
import { RoutinesViews } from './routines.views.js';
import { SportViews } from './sport.views.js';
import { TravelViews } from './travel.views.js';

/** Lectures des écrans (GET /views/...) : les écritures passent par /rpc. */
@Module({
  controllers: [
    CardsViews,
    RoutinesViews,
    ReadingViews,
    BudgetViews,
    SportViews,
    FoodViews,
    TravelViews,
    LifeViews,
    ReviewViews,
    BrainViews,
    ProgressViews,
    ProfileViews,
    RemindersViews,
    RecapViews,
  ],
})
export class ViewsModule {}

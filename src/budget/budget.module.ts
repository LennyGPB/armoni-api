import { Module } from '@nestjs/common';

import { BudgetPlanController } from './plan.controller.js';

@Module({ controllers: [BudgetPlanController] })
export class BudgetModule {}

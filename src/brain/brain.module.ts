import { Module } from '@nestjs/common';

import { BrainController } from './brain.controller.js';

@Module({ controllers: [BrainController] })
export class BrainModule {}

import { Module } from '@nestjs/common';

import { DumpController } from './dump.controller.js';
import { DumpService } from './dump.service.js';

@Module({
  controllers: [DumpController],
  providers: [DumpService],
})
export class DumpModule {}

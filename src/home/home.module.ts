import { Module } from '@nestjs/common';

import { CheckinService } from './checkin.service.js';
import { HomeController } from './home.controller.js';
import { HomeService } from './home.service.js';

@Module({
  controllers: [HomeController],
  providers: [HomeService, CheckinService],
})
export class HomeModule {}

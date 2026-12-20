import { Module } from '@nestjs/common';

import { CheckinService } from './checkin.service.js';
import { HomeController } from './home.controller.js';
import { HomeService } from './home.service.js';
import { LinkService } from './link.service.js';

@Module({
  controllers: [HomeController],
  providers: [HomeService, CheckinService, LinkService],
})
export class HomeModule {}

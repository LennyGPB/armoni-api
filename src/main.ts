import 'dotenv/config';
import { Logger, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';

import { AppModule } from './app.module.js';
import { env } from './config/env.js';

async function bootstrap() {
  const config = env(); // échoue tout de suite si la configuration est invalide
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  // Derrière le proxy de Railway : la vraie IP client sert au rate limit.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  // Corps de requête limités (un dump fait au plus quelques Ko).
  app.useBodyParser('json', { limit: '64kb' });
  app.enableCors({
    origin: config.CORS_ORIGINS.length > 0 ? config.CORS_ORIGINS : false,
  });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();

  await app.listen(config.PORT);
  Logger.log(`API prête sur le port ${config.PORT}`, 'Bootstrap');
}
await bootstrap();

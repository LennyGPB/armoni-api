import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import 'dotenv/config';
import { AppModule } from './../src/app.module.js';

describe('API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health répond sans jeton', () =>
    request(app.getHttpServer()).get('/health').expect(200));

  it('GET /me exige un jeton', () =>
    request(app.getHttpServer()).get('/me').expect(401));

  it('refuse un DTO avec une clé inconnue', () =>
    request(app.getHttpServer())
      .post('/auth/sign-in')
      .send({ email: 'a@b.co', password: 'x', admin: true })
      .expect(400));
});

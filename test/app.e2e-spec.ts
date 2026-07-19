import { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import * as moment from 'moment';
import * as request from 'supertest';

import { AVAILABILITY_CACHE } from './../src/domain/ports/availability-cache';
import { ALQUILA_TU_CANCHA_CLIENT } from './../src/domain/ports/aquila-tu-cancha.client';
import { CIRCUIT_BREAKER } from './../src/domain/ports/circuit-breaker';
import { RATE_LIMITER } from './../src/domain/ports/rate-limiter';
import { AppModule } from './../src/app.module';

jest.setTimeout(60_000);

describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ALQUILA_TU_CANCHA_CLIENT)
      .useValue({
        getClubs: jest.fn().mockResolvedValue([{ id: 1 }]),
        getCourts: jest.fn().mockResolvedValue([{ id: 2 }]),
        getAvailableSlots: jest.fn().mockResolvedValue([]),
      })
      .overrideProvider(AVAILABILITY_CACHE)
      .useValue({
        getClubs: jest.fn().mockResolvedValue(null),
        getStaleClubs: jest.fn().mockResolvedValue(null),
        setClubs: jest.fn().mockResolvedValue(undefined),
        getCourts: jest.fn().mockResolvedValue(null),
        getStaleCourts: jest.fn().mockResolvedValue(null),
        setCourts: jest.fn().mockResolvedValue(undefined),
        getSlots: jest.fn().mockResolvedValue(null),
        getStaleSlots: jest.fn().mockResolvedValue(null),
        setSlots: jest.fn().mockResolvedValue(undefined),
        invalidateSlots: jest.fn().mockResolvedValue(undefined),
        invalidateCourts: jest.fn().mockResolvedValue(undefined),
        setClubPlace: jest.fn().mockResolvedValue(undefined),
        getClubPlace: jest.fn().mockResolvedValue(null),
        getClubCourtKeys: jest.fn().mockResolvedValue([]),
      })
      .overrideProvider(RATE_LIMITER)
      .useValue({ acquire: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(CIRCUIT_BREAKER)
      .useValue({
        execute: jest.fn((fn: () => Promise<unknown>) => fn()),
        getState: jest.fn().mockReturnValue('CLOSED'),
        getStats: jest.fn().mockReturnValue({
          state: 'CLOSED',
          failures: 0,
          lastFailure: null,
          totalRequests: 0,
          successfulRequests: 0,
        }),
      })
      .compile();

    app = moduleFixture.createNestApplication(
      new FastifyAdapter({ logger: true }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/search returns availability without consulting the mock test endpoint', async () => {
    const date = moment().add(1, 'day').format('YYYY-MM-DD');
    const placeId = 'ChIJoYUAHyvmopUR4xJzVPBE_Lw';
    const response = await request(app.getHttpServer())
      .get(`/search?placeId=${placeId}&date=${date}`)
      .expect(200);

    expect(response.body).toEqual([
      { id: 1, courts: [{ id: 2, available: [] }] },
    ]);
  });
});

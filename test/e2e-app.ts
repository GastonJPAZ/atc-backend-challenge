import { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';

import { AppModule } from '../src/app.module';
import { Club } from '../src/domain/model/club';
import { Court } from '../src/domain/model/court';
import { Slot } from '../src/domain/model/slot';
import { AlquilaTuCanchaClient } from '../src/domain/ports/aquila-tu-cancha.client';
import { CACHE, CachePort } from '../src/domain/ports/cache.port';
import { HTTPAlquilaTuCanchaClient } from '../src/infrastructure/clients/http-alquila-tu-cancha.client';

export class FakeAtcClient implements AlquilaTuCanchaClient {
  clubs: Club[] = [];
  courtsByClub: Record<number, Court[]> = {};
  slotsByCourt: Record<string, Slot[]> = {};
  calls = { getClubs: 0, getCourts: 0, getAvailableSlots: 0 };

  async getClubs(): Promise<Club[]> {
    this.calls.getClubs++;
    return this.clubs;
  }

  async getCourts(clubId: number): Promise<Court[]> {
    this.calls.getCourts++;
    return this.courtsByClub[clubId] ?? [];
  }

  async getAvailableSlots(clubId: number, courtId: number): Promise<Slot[]> {
    this.calls.getAvailableSlots++;
    return this.slotsByCourt[`${clubId}:${courtId}`] ?? [];
  }
}

export async function bootTestApp(
  inner: AlquilaTuCanchaClient,
  cache: CachePort,
): Promise<INestApplication> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(HTTPAlquilaTuCanchaClient)
    .useValue(inner)
    .overrideProvider(CACHE)
    .useValue(cache)
    .compile();

  const app = moduleFixture.createNestApplication(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

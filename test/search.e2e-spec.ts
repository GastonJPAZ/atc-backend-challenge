import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

import { InMemoryCache } from '../src/infrastructure/cache/in-memory-cache.service';
import { buildClub, buildCourt, buildSlot } from './builders';
import { bootTestApp, FakeAtcClient } from './e2e-app';

jest.setTimeout(30_000);

describe('GET /search (e2e)', () => {
  let app: INestApplication;

  afterEach(async () => {
    await app?.close();
  });

  const seededClient = (): FakeAtcClient => {
    const inner = new FakeAtcClient();
    inner.clubs = [buildClub({ id: 1, name: 'Club Uno' })];
    inner.courtsByClub[1] = [buildCourt({ id: 11, name: 'Cancha 1' })];
    inner.slotsByCourt['1:11'] = [buildSlot('10:00')];
    return inner;
  };

  it('returns the composed availability', async () => {
    const inner = seededClient();
    app = await bootTestApp(inner, new InMemoryCache());

    const response = await request(app.getHttpServer())
      .get('/search?placeId=place&date=2022-08-25')
      .expect(200);

    expect(response.body).toEqual([
      {
        ...buildClub({ id: 1, name: 'Club Uno' }),
        courts: [
          {
            ...buildCourt({ id: 11, name: 'Cancha 1' }),
            available: [buildSlot('10:00')],
          },
        ],
      },
    ]);
  });

  it('serves the second identical search from cache', async () => {
    const inner = seededClient();
    app = await bootTestApp(inner, new InMemoryCache());

    await request(app.getHttpServer())
      .get('/search?placeId=place&date=2022-08-25')
      .expect(200);
    await request(app.getHttpServer())
      .get('/search?placeId=place&date=2022-08-25')
      .expect(200);

    expect(inner.calls.getClubs).toBe(1);
    expect(inner.calls.getAvailableSlots).toBe(1);
  });

  it('rejects an invalid date with 400', async () => {
    app = await bootTestApp(new FakeAtcClient(), new InMemoryCache());

    await request(app.getHttpServer())
      .get('/search?placeId=place&date=not-a-date')
      .expect(400);
  });
});

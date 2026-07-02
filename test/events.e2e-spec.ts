import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

import { InMemoryCache } from '../src/infrastructure/cache/in-memory-cache.service';
import { buildClub, buildCourt, buildSlot } from './builders';
import { bootTestApp, FakeAtcClient } from './e2e-app';

jest.setTimeout(30_000);

const flush = () =>
  new Promise<void>((resolve) => setImmediate(() => resolve()));

describe('POST /events (e2e)', () => {
  let app: INestApplication;

  afterEach(async () => {
    await app?.close();
  });

  it('invalidates cached availability after a booking event', async () => {
    const inner = new FakeAtcClient();
    inner.clubs = [buildClub({ id: 1 })];
    inner.courtsByClub[1] = [buildCourt({ id: 11 })];
    inner.slotsByCourt['1:11'] = [buildSlot('10:00')];
    app = await bootTestApp(inner, new InMemoryCache());

    await request(app.getHttpServer())
      .get('/search?placeId=place&date=2022-08-25')
      .expect(200);
    expect(inner.calls.getAvailableSlots).toBe(1);

    await request(app.getHttpServer())
      .post('/events')
      .send({
        type: 'booking_created',
        clubId: 1,
        courtId: 11,
        slot: buildSlot('10:00'),
      })
      .expect(201);
    await flush();

    await request(app.getHttpServer())
      .get('/search?placeId=place&date=2022-08-25')
      .expect(200);
    expect(inner.calls.getAvailableSlots).toBe(2);
  });

  it('rejects a malformed event with 400', async () => {
    app = await bootTestApp(new FakeAtcClient(), new InMemoryCache());

    await request(app.getHttpServer())
      .post('/events')
      .send({ type: 'nope' })
      .expect(400);
  });
});

import { HttpService } from '@nestjs/axios';
import { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import { Redis } from 'ioredis';
import * as request from 'supertest';

import { cacheKeys } from '../src/infrastructure/cache/cache-keys';
import { AppModule } from './../src/app.module';

jest.setTimeout(90_000);

// Agregado por Iván Bazán: atraviesa la app entera — POST /events ⇒ EventBus ⇒ handler ⇒
// invalidador ⇒ Redis. Los unit tests verifican QUÉ se invalida; esto verifica que el cableado
// exista. Es el único test capaz de detectar un handler correcto pero no registrado en
// `app.module`: un bug que pasa todos sus unit tests y no invalida nada en producción.

const DATE = '2022-08-19';
const PLACE_ID = 'ChIJW9fXNZNTtpURV6VYAumGQOw';

// El slot de un evento real del mock: fechado con el dato crudo, nunca con el del usuario.
const SLOT_CRUDO = {
  price: 4000,
  duration: 60,
  datetime: '2022-08-20 10:00',
  start: '10:00',
  end: '11:00',
  _priority: 0,
};

describe('Invalidación por eventos (e2e)', () => {
  let app: INestApplication;
  let redis: Redis;
  let clubId: number;
  let courtId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');

    const search = await request(app.getHttpServer())
      .get(`/search?placeId=${PLACE_ID}&date=${DATE}`)
      .expect(200);

    clubId = search.body[0].id;
    courtId = search.body[0].courts[0].id;
  });

  afterAll(async () => {
    await app.close();
    await redis.quit();
  });

  const emitir = (evento: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/events').send(evento).expect(201);

  it('la búsqueda dejó en caché los datos y los tres índices', async () => {
    await expect(
      redis.exists(cacheKeys.slots(clubId, courtId, DATE)),
    ).resolves.toBe(1);
    await expect(redis.exists(cacheKeys.courts(clubId))).resolves.toBe(1);
    await expect(redis.exists(cacheKeys.clubs(PLACE_ID))).resolves.toBe(1);
    await expect(redis.exists(cacheKeys.clubPlace(clubId))).resolves.toBe(1);
    await expect(redis.exists(cacheKeys.courtIds(clubId))).resolves.toBe(1);
    await expect(
      redis.exists(cacheKeys.slotDates(clubId, courtId)),
    ).resolves.toBe(1);
  });

  it('booking_created invalida los slots de esa cancha y no toca los estáticos', async () => {
    const slotsKey = cacheKeys.slots(clubId, courtId, DATE);
    expect(await redis.exists(slotsKey)).toBe(1);

    await emitir({
      type: 'booking_created',
      clubId,
      courtId,
      slot: SLOT_CRUDO,
    });

    await esperarHasta(async () => (await redis.exists(slotsKey)) === 0);

    expect(await redis.exists(cacheKeys.courts(clubId))).toBe(1);
    expect(await redis.exists(cacheKeys.clubs(PLACE_ID))).toBe(1);
  });

  it('tras la invalidación, /search se recompone y sigue coincidiendo con el oráculo', async () => {
    const respuesta = await request(app.getHttpServer())
      .get(`/search?placeId=${PLACE_ID}&date=${DATE}`)
      .expect(200);

    const oraculo = await app
      .get(HttpService)
      .axiosRef.get(
        `http://localhost:4000/test?placeId=${PLACE_ID}&date=${DATE}`,
      );

    expect(sinBooked(respuesta.body)).toEqual(sinBooked(oraculo.data));

    await expect(
      redis.exists(cacheKeys.slots(clubId, courtId, DATE)),
    ).resolves.toBe(1);
  });

  it('court_updated invalida la lista de canchas y deja los slots intactos', async () => {
    const courtsKey = cacheKeys.courts(clubId);
    const slotsKey = cacheKeys.slots(clubId, courtId, DATE);
    expect(await redis.exists(courtsKey)).toBe(1);
    expect(await redis.exists(slotsKey)).toBe(1);

    await emitir({
      type: 'court_updated',
      clubId,
      courtId,
      fields: ['name'],
    });

    await esperarHasta(async () => (await redis.exists(courtsKey)) === 0);

    expect(await redis.exists(slotsKey)).toBe(1);
  });

  it('club_updated sin openhours invalida el estático del club y no los slots', async () => {
    const clubsKey = cacheKeys.clubs(PLACE_ID);
    const slotsKey = cacheKeys.slots(clubId, courtId, DATE);
    expect(await redis.exists(clubsKey)).toBe(1);
    expect(await redis.exists(slotsKey)).toBe(1);

    await emitir({
      type: 'club_updated',
      clubId,
      fields: ['logo_url'],
    });

    await esperarHasta(async () => (await redis.exists(clubsKey)) === 0);

    expect(await redis.exists(slotsKey)).toBe(1);
  });

  it('club_updated con openhours arrastra los slots de todas las canchas del club', async () => {
    const slotsKey = cacheKeys.slots(clubId, courtId, DATE);
    expect(await redis.exists(slotsKey)).toBe(1);

    await emitir({
      type: 'club_updated',
      clubId,
      fields: ['openhours'],
    });

    await esperarHasta(async () => (await redis.exists(slotsKey)) === 0);
  });

  it('un evento con fields vacío no invalida nada', async () => {
    await request(app.getHttpServer())
      .get(`/search?placeId=${PLACE_ID}&date=${DATE}`)
      .expect(200);

    const clubsKey = cacheKeys.clubs(PLACE_ID);
    const courtsKey = cacheKeys.courts(clubId);
    expect(await redis.exists(clubsKey)).toBe(1);
    expect(await redis.exists(courtsKey)).toBe(1);

    await emitir({ type: 'club_updated', clubId, fields: [] });
    await emitir({ type: 'court_updated', clubId, courtId, fields: [] });

    await new Promise<void>((resolve) => setTimeout(resolve, 250));

    expect(await redis.exists(clubsKey)).toBe(1);
    expect(await redis.exists(courtsKey)).toBe(1);
  });
});

const sinBooked = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (key, v) => (key === 'booked' ? undefined : v)),
  );

// Agregado por Iván Bazán: NO es un `sleep` — sondea hasta que la condición se cumple, con tope.
async function esperarHasta(
  condicion: () => Promise<boolean>,
  timeoutMs = 10_000,
): Promise<void> {
  const limite = Date.now() + timeoutMs;
  while (!(await condicion())) {
    if (Date.now() > limite) {
      throw new Error(
        `La invalidación no ocurrió en ${timeoutMs}ms. ` +
          '¿El handler está registrado en app.module?',
      );
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

import { HttpService } from '@nestjs/axios';
import { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import { Redis } from 'ioredis';
import * as request from 'supertest';

import { cacheKeys } from '../src/infrastructure/cache/cache-keys';
import { AppModule } from './../src/app.module';

jest.setTimeout(90_000);

// Agregado por Iván Bazán: integración de la invalidación por eventos (Fase 5) contra Redis y
// mock reales, atravesando la app entera: POST /events ⇒ EventBus ⇒ handler ⇒ invalidador ⇒ Redis.
//
// Los unit tests verifican QUÉ se invalida; esto verifica que el cableado exista de punta a punta.
// Es la clase de bug que ningún unit test puede atrapar: un handler correcto pero no registrado en
// `app.module` pasa todos sus tests y no invalida nada en producción.

const DATE = '2022-08-19';
const PLACE_ID = 'ChIJW9fXNZNTtpURV6VYAumGQOw';

// El slot que viaja dentro de un evento real del mock: fechado con el dato crudo (2022-08-20),
// nunca con la fecha que consulta el usuario. Ver hecho 1 de la sección 5.2.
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

    // Una sola búsqueda para toda la suite: puebla el caché y da un club/cancha reales sobre los
    // que operar. Se toman del resultado en vez de cablear ids: si el dataset del mock cambia, el
    // test sigue siendo válido.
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

    // El EventBus despacha sin que el POST espere al handler, así que se espera por el HECHO
    // observable (la clave desapareció) y no por un tiempo fijo.
    await esperarHasta(async () => (await redis.exists(slotsKey)) === 0);

    // Los estáticos siguen: una reserva no cambia el nombre ni los atributos de nada.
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

    // Se ignora `booked` por el Bug A del mock, igual que en availability.e2e-spec.
    expect(sinBooked(respuesta.body)).toEqual(sinBooked(oraculo.data));

    // Y la clave volvió a poblarse: el read-through rehizo el trabajo que la invalidación deshizo.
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

    // `name` y `attributes` no afectan disponibilidad: tirar los slots costaría re-consultarlos
    // al mock a cambio de nada.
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

    // openhours cambia el horario de apertura y por lo tanto qué slots existen.
    await esperarHasta(async () => (await redis.exists(slotsKey)) === 0);
  });

  it('un evento con fields vacío no invalida nada', async () => {
    // Se repuebla el caché para tener algo que perder.
    await request(app.getHttpServer())
      .get(`/search?placeId=${PLACE_ID}&date=${DATE}`)
      .expect(200);

    const clubsKey = cacheKeys.clubs(PLACE_ID);
    const courtsKey = cacheKeys.courts(clubId);
    expect(await redis.exists(clubsKey)).toBe(1);
    expect(await redis.exists(courtsKey)).toBe(1);

    await emitir({ type: 'club_updated', clubId, fields: [] });
    await emitir({ type: 'court_updated', clubId, courtId, fields: [] });

    // `fields: []` es un caso real (el mock filtra con `Math.random() > 0.5`) y significa que no
    // cambió nada. No hay evento negativo que esperar, así que se cede el control lo suficiente
    // como para que una invalidación equivocada ya hubiera ocurrido.
    await new Promise<void>((resolve) => setTimeout(resolve, 250));

    expect(await redis.exists(clubsKey)).toBe(1);
    expect(await redis.exists(courtsKey)).toBe(1);
  });
});

const sinBooked = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (key, v) => (key === 'booked' ? undefined : v)),
  );

// Agregado por Iván Bazán: espera por un hecho observable, con tope. No es un `sleep`: no fija
// una duración, sino que sondea hasta que la condición se cumple y falla con un mensaje útil.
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

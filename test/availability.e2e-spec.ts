import { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { Club } from '../src/domain/model/club';
import { Court } from '../src/domain/model/court';
import { Slot } from '../src/domain/model/slot';
import { Zone } from '../src/domain/model/zone';
import { CACHE_REPOSITORY } from '../src/infrastructure/cache/cache.repository';
import { HTTPAlquilaTuCanchaClient } from '../src/infrastructure/clients/http-alquila-tu-cancha.client';
import { InMemoryCacheRepository } from './doubles/in-memory-cache.repository';
import { StubAlquilaTuCanchaClient } from './doubles/stub-alquila-tu-cancha.client';

/**
 * Tests de punta a punta: levantan la aplicación entera (controllers, CQRS,
 * cliente cacheado, handlers de eventos) y verifican el recorrido completo.
 *
 * Se reemplazan solo las dos fronteras externas:
 *  - el cliente HTTP, por un stub, para poder simular caídas y contar requests
 *  - Redis, por un cache en memoria, para que corran sin infraestructura
 *
 * Todo lo del medio es el código real.
 */
describe('Disponibilidad (e2e)', () => {
  const PLACE_ID = 'ChIJW9fXNZNTtpURV6VYAumGQOw';
  const DATE = '2022-08-25';

  let app: INestApplication;
  let origin: StubAlquilaTuCanchaClient;
  let cache: InMemoryCacheRepository;

  const search = (date = DATE) =>
    request(app.getHttpServer()).get(
      `/search?placeId=${PLACE_ID}&date=${date}`,
    );

  const sendEvent = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/events').send(body);

  beforeAll(() => {
    // El precalentado no aporta nada acá y ensuciaría los contadores de
    // requests con tráfico de fondo.
    process.env.WARMUP_ENABLED = 'false';
  });

  beforeEach(async () => {
    origin = new StubAlquilaTuCanchaClient();
    cache = new InMemoryCacheRepository();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HTTPAlquilaTuCanchaClient)
      .useValue(origin)
      .overrideProvider(CACHE_REPOSITORY)
      .useValue(cache)
      .compile();

    app = moduleFixture.createNestApplication(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('búsqueda', () => {
    it('devuelve los clubes con sus canchas y disponibilidad', async () => {
      const { body } = await search().expect(200);

      expect(body).toEqual([
        {
          id: 1,
          courts: [
            { id: 10, available: [slot('09:00')] },
            { id: 11, available: [slot('10:00')] },
          ],
        },
        { id: 2, courts: [{ id: 20, available: [slot('11:00')] }] },
      ]);
    });

    it('la segunda búsqueda no vuelve a consultar el origen', async () => {
      await search().expect(200);
      const afterFirst = origin.calls;

      await search().expect(200);

      expect(origin.calls).toBe(afterFirst);
    });

    it('avisa por headers que la respuesta está fresca y completa', async () => {
      const response = await search().expect(200);

      expect(response.headers['x-data-freshness']).toBe('fresh');
      expect(response.headers['x-data-complete']).toBe('true');
    });
  });

  describe('reacción a los eventos', () => {
    it('una reserva se refleja en la búsqueda siguiente', async () => {
      await search().expect(200);

      origin.slots['1_10_2022-08-25'] = [];
      await sendEvent({
        type: 'booking_created',
        clubId: 1,
        courtId: 10,
        slot: { ...slot('09:00'), datetime: `${DATE} 09:00` },
      }).expect(201);

      const { body } = await search().expect(200);
      expect(body[0].courts[0].available).toEqual([]);
    });

    it('la reserva no invalida el resto del cache', async () => {
      await search().expect(200);
      const afterFirst = origin.calls;

      await sendEvent({
        type: 'booking_created',
        clubId: 1,
        courtId: 10,
        slot: { ...slot('09:00'), datetime: `${DATE} 09:00` },
      }).expect(201);
      await search().expect(200);

      // Solo se repite la consulta de esa cancha en esa fecha.
      expect(origin.calls).toBe(afterFirst + 1);
    });

    it('un cambio de nombre de cancha se refleja sin repedir disponibilidad', async () => {
      await search().expect(200);
      const slotCallsBefore = origin.slotCalls;
      origin.courts['1'] = [{ id: 10, name: 'Cancha renombrada' } as Court];

      await sendEvent({
        type: 'court_updated',
        clubId: 1,
        courtId: 10,
        fields: ['name'],
      }).expect(201);

      const { body } = await search().expect(200);
      expect(body[0].courts[0].name).toBe('Cancha renombrada');
      expect(origin.slotCalls).toBe(slotCallsBefore);
    });

    it('club_updated sin openhours no toca la disponibilidad', async () => {
      await search().expect(200);
      const slotCallsBefore = origin.slotCalls;

      await sendEvent({
        type: 'club_updated',
        clubId: 1,
        fields: ['attributes', 'logo_url'],
      }).expect(201);
      await search().expect(200);

      expect(origin.slotCalls).toBe(slotCallsBefore);
    });

    it('club_updated con openhours invalida la disponibilidad del club', async () => {
      await search().expect(200);
      const slotCallsBefore = origin.slotCalls;

      await sendEvent({
        type: 'club_updated',
        clubId: 1,
        fields: ['openhours'],
      }).expect(201);
      await search().expect(200);

      // Las 2 canchas del club 1, y ninguna del club 2.
      expect(origin.slotCalls).toBe(slotCallsBefore + 2);
    });
  });

  describe('cuando el origen se cae', () => {
    it('sigue respondiendo con lo que tiene cacheado', async () => {
      await search().expect(200);
      origin.down = true;

      const { body } = await search().expect(200);

      expect(body).toHaveLength(2);
    });

    it('devuelve datos viejos y lo avisa por header', async () => {
      await search().expect(200);
      // Vence el cache fresco pero sobrevive la copia de emergencia.
      cache.expireFresh();
      origin.down = true;

      const response = await search().expect(200);

      expect(response.body).toHaveLength(2);
      expect(response.headers['x-data-freshness']).toBe('stale');
    });

    it('omite la cancha que falla y marca la respuesta como incompleta', async () => {
      // Una fecha que nunca se cacheó: no hay ni copia de emergencia a la que
      // recurrir, así que esa cancha no se puede resolver de ninguna forma.
      origin.failSlotsFor = '1_11_2022-08-26';

      const response = await search('2022-08-26').expect(200);

      expect(response.headers['x-data-complete']).toBe('false');
      expect(response.body[0].courts).toEqual([{ id: 10, available: [] }]);
      // El resto de la respuesta llega igual.
      expect(response.body[1].courts).toHaveLength(1);
    });

    it('falla si no puede resolver ni el listado de clubes', async () => {
      origin.down = true;

      await search().expect(500);
    });
  });
});

function slot(start: string): Slot {
  return {
    price: 4000,
    duration: 60,
    datetime: `2022-08-25 ${start}`,
    start,
    end: '10:00',
    _priority: 0,
  };
}

export type { Club, Zone };

import { HttpService } from '@nestjs/axios';
import { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from './../src/app.module';

jest.setTimeout(60_000);

// Agregado por Iván Bazán: gate de correctitud propio, inmune al Bug A del mock.
//
// El e2e provisto (app.e2e-spec.ts) compara `/search` contra `/test` con igualdad exacta, y se
// queda intacto como referencia. El problema: `/test` (mock/data/index.js:46-53) hace `{...slot}`
// sin limpiar la clave `booked`, mientras `/slots` (index.js:100-104) la limpia con
// `booked: undefined`. Los datos crudos no traen la clave, pero en cuanto un `booking_cancelled`
// pone `slot.booked = false` el slot sigue pasando el filtro `!slot.booked` y `/test` emite
// `"booked": false` de forma permanente — algo que `/search` no puede reproducir.
//
// Resultado: el e2e provisto sólo pasa contra un mock recién reiniciado. Este spec compara la
// misma cosa ignorando esa clave, así que sirve de gate sin depender del uptime del mock.
const stripBooked = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (key, v) => (key === 'booked' ? undefined : v)),
  );

const DATE = '2022-08-19';
const PLACE_ID = 'ChIJW9fXNZNTtpURV6VYAumGQOw';

describe('Disponibilidad (e2e, tolerante al Bug A del mock)', () => {
  let app: INestApplication;
  // Agregado por Iván Bazán: una sola búsqueda compartida por todos los tests. Cada /search en
  // frío cuesta 24 de las 60 requests/min del mock, y por el Bug B (server.js:16-29) cada 429
  // descuenta presupuesto de forma permanente. Repetir la búsqueda por test agotaría el límite.
  let searchBody: any;
  let oracleBody: any;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication(new FastifyAdapter());
    const http = app.get(HttpService);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const response = await request(app.getHttpServer())
      .get(`/search?placeId=${PLACE_ID}&date=${DATE}`)
      .expect(200);
    searchBody = response.body;

    const oracle = await http.axiosRef.get(
      `http://localhost:4000/test?placeId=${PLACE_ID}&date=${DATE}`,
    );
    oracleBody = oracle.data;
  });

  afterAll(async () => {
    // Agregado por Iván Bazán: cierra la app para no dejar handles abiertos entre suites
    await app.close();
  });

  it('/search coincide con el oráculo /test ignorando la clave `booked`', () => {
    expect(stripBooked(searchBody)).toEqual(stripBooked(oracleBody));
  });

  // Agregado por Iván Bazán: criterio de salida de la Fase 3 — la búsqueda caliente se sirve del
  // caché. Es la única aserción de la suite que mira el reloj, y se banca serlo: la diferencia es
  // de tres órdenes de magnitud (una búsqueda fría son 24 requests al mock con 3s+1s+0.5s de
  // latencia cableada; una caliente son lecturas a Redis en memoria). El umbral es 1s contra los
  // ~5s en frío, o sea 5× de margen, para que no dependa de lo cargada que esté la máquina.
  it('la segunda búsqueda se sirve del caché, en una fracción del tiempo y sin deformar el dato', async () => {
    const comienzo = Date.now();
    const respuesta = await request(app.getHttpServer())
      .get(`/search?placeId=${PLACE_ID}&date=${DATE}`)
      .expect(200);
    const transcurrido = Date.now() - comienzo;

    // Idéntica a la fría: el round-trip por Redis no altera el contrato.
    expect(respuesta.body).toEqual(searchBody);
    expect(transcurrido).toBeLessThan(1000);
  });

  it('devuelve los clubes con sus canchas y la forma completa del modelo', () => {
    expect(searchBody.length).toBeGreaterThan(0);
    const [club] = searchBody;
    // Agregado por Iván Bazán: verifica que los modelos completados de la Fase 1 llegan al borde
    expect(club).toMatchObject({
      id: expect.any(Number),
      name: expect.any(String),
      permalink: expect.any(String),
      location: { city: expect.any(String) },
      zone: { placeid: PLACE_ID },
      openhours: expect.any(Array),
      courts: expect.any(Array),
    });
    expect(club.courts[0]).toMatchObject({
      id: expect.any(Number),
      name: expect.any(String),
      attributes: { floor: expect.any(String) },
      sports: expect.any(Array),
      available: expect.any(Array),
    });
  });
});

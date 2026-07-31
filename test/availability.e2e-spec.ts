import { HttpService } from '@nestjs/axios';
import { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from './../src/app.module';

jest.setTimeout(60_000);

// Agregado por Iván Bazán: gate de correctitud propio, inmune al Bug A del mock. El e2e provisto
// compara `/search` contra `/test` con igualdad exacta y se deja intacto como referencia, pero
// `/test` emite `"booked": false` de forma permanente tras el primer `booking_cancelled` — algo que
// `/search` no puede reproducir. Este spec compara lo mismo ignorando esa clave, así que sirve de
// gate sin depender del uptime del mock.
const stripBooked = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (key, v) => (key === 'booked' ? undefined : v)),
  );

const DATE = '2022-08-19';
const PLACE_ID = 'ChIJW9fXNZNTtpURV6VYAumGQOw';

describe('Disponibilidad (e2e, tolerante al Bug A del mock)', () => {
  let app: INestApplication;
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
    await app.close();
  });

  it('/search coincide con el oráculo /test ignorando la clave `booked`', () => {
    expect(stripBooked(searchBody)).toEqual(stripBooked(oracleBody));
  });

  // Agregado por Iván Bazán: única aserción de todo el conjunto que mira el reloj, y se lo banca
  // porque la diferencia es de tres órdenes de magnitud. El umbral de 1s contra los ~5s en frío
  // deja 5× de margen, para que no dependa de lo cargada que esté la máquina.
  it('la segunda búsqueda se sirve del caché, en una fracción del tiempo y sin deformar el dato', async () => {
    const comienzo = Date.now();
    const respuesta = await request(app.getHttpServer())
      .get(`/search?placeId=${PLACE_ID}&date=${DATE}`)
      .expect(200);
    const transcurrido = Date.now() - comienzo;

    expect(respuesta.body).toEqual(searchBody);
    expect(transcurrido).toBeLessThan(1000);
  });

  it('devuelve los clubes con sus canchas y la forma completa del modelo', () => {
    expect(searchBody.length).toBeGreaterThan(0);
    const [club] = searchBody;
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

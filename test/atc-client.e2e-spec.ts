import { HttpModule, HttpService } from '@nestjs/axios';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import * as moment from 'moment';

import { AtcUpstreamError } from '../src/domain/errors/atc-upstream.error';
import { HTTPAlquilaTuCanchaClient } from '../src/infrastructure/clients/http-alquila-tu-cancha.client';

jest.setTimeout(30_000);

// Agregado por Iván Bazán: integración del client contra el mock REAL. Los unit tests mockean
// el 404; esto verifica que el mock efectivamente responde 404 y que el client lo traduce a [].
// Es la condición de salida de la Fase 1: un 404 del upstream ya no tumba la búsqueda.
describe('HTTPAlquilaTuCanchaClient (integración contra el mock real)', () => {
  let client: HTTPAlquilaTuCanchaClient;
  let httpService: HttpService;
  const CLUB_INEXISTENTE = 999999;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [HttpModule, ConfigModule.forRoot()],
    }).compile();

    httpService = moduleFixture.get(HttpService);
    client = new HTTPAlquilaTuCanchaClient(
      httpService,
      moduleFixture.get(ConfigService),
    );
  });

  it('getCourts devuelve [] ante el 404 real del mock', async () => {
    await expect(client.getCourts(CLUB_INEXISTENTE)).resolves.toEqual([]);
  });

  it('getAvailableSlots devuelve [] ante el 404 real del mock', async () => {
    await expect(
      client.getAvailableSlots(
        CLUB_INEXISTENTE,
        1,
        moment('2022-08-19').toDate(),
      ),
    ).resolves.toEqual([]);
  });

  // Agregado por Iván Bazán: /clubs con placeId inexistente responde 200 con [] (verificado),
  // no 404 — de ahí que getClubs no traduzca 404 a vacío.
  it('getClubs devuelve [] con 200 cuando el placeId no existe', async () => {
    await expect(client.getClubs('placeId-inexistente')).resolves.toEqual([]);
  });

  it('un timeout imposible produce AtcUpstreamError, no un AxiosError crudo', async () => {
    // Agregado por Iván Bazán: 1ms de timeout fuerza el fallo de forma determinista contra
    // /clubs, que tarda 3s por diseño (mock/server.js:48). Sólo se sobreescribe el timeout:
    // el base_url tiene que seguir siendo el real, o el test pasaría por la razón equivocada.
    const impatient = new HTTPAlquilaTuCanchaClient(httpService, {
      get: <T>(key: string, defaultValue: T) =>
        key === 'ATC_HTTP_TIMEOUT_MS' ? (1 as unknown as T) : defaultValue,
    } as unknown as ConfigService);

    await expect(
      impatient.getClubs('ChIJW9fXNZNTtpURV6VYAumGQOw'),
    ).rejects.toBeInstanceOf(AtcUpstreamError);
  });
});

import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosError, AxiosRequestHeaders, AxiosResponse } from 'axios';
import * as moment from 'moment';

import { AtcUpstreamError } from '../../domain/errors/atc-upstream.error';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

// Agregado por Iván Bazán: specs del client HTTP — 404 como vacío, timeout tipado y timeout configurable
describe('HTTPAlquilaTuCanchaClient', () => {
  let get: jest.Mock;
  let client: HTTPAlquilaTuCanchaClient;

  const buildClient = (config: Record<string, string> = {}) => {
    get = jest.fn();
    const httpService = { axiosRef: { get } } as unknown as HttpService;
    const configService = {
      get: <T>(key: string, defaultValue: T) =>
        key in config ? (config[key] as unknown as T) : defaultValue,
    } as unknown as ConfigService;
    return new HTTPAlquilaTuCanchaClient(httpService, configService);
  };

  const ok = <T>(data: T): AxiosResponse<T> =>
    ({ data, status: 200 } as AxiosResponse<T>);

  const axiosErrorWithStatus = (status: number): AxiosError => {
    const error = new AxiosError('Request failed');
    error.response = {
      status,
      statusText: '',
      data: undefined,
      headers: {},
      config: { headers: {} as AxiosRequestHeaders },
    } as AxiosResponse;
    return error;
  };

  const timeoutError = (): AxiosError =>
    new AxiosError('timeout of 8000ms exceeded', AxiosError.ECONNABORTED);

  beforeEach(() => {
    client = buildClient();
  });

  describe('getAvailableSlots', () => {
    it('devuelve [] cuando el mock responde 404 (cancha sin disponibilidad)', async () => {
      get.mockRejectedValue(axiosErrorWithStatus(404));

      await expect(
        client.getAvailableSlots(1, 2, moment('2022-08-19').toDate()),
      ).resolves.toEqual([]);
    });

    it('propaga los slots cuando el mock responde 200', async () => {
      const slots = [{ price: 4000, duration: 60 }];
      get.mockResolvedValue(ok(slots));

      await expect(
        client.getAvailableSlots(1, 2, moment('2022-08-19').toDate()),
      ).resolves.toEqual(slots);
    });

    it('formatea la fecha como YYYY-MM-DD en el query param', async () => {
      get.mockResolvedValue(ok([]));

      await client.getAvailableSlots(1, 2, moment('2022-08-19').toDate());

      expect(get).toHaveBeenCalledWith(
        '/clubs/1/courts/2/slots',
        expect.objectContaining({ params: { date: '2022-08-19' } }),
      );
    });

    it('envuelve el timeout en AtcUpstreamError, no propaga el AxiosError crudo', async () => {
      get.mockRejectedValue(timeoutError());

      const promise = client.getAvailableSlots(
        1,
        2,
        moment('2022-08-19').toDate(),
      );

      await expect(promise).rejects.toBeInstanceOf(AtcUpstreamError);
      await expect(promise).rejects.not.toBeInstanceOf(AxiosError);
    });
  });

  describe('getCourts', () => {
    it('devuelve [] cuando el mock responde 404 (club sin canchas)', async () => {
      get.mockRejectedValue(axiosErrorWithStatus(404));

      await expect(client.getCourts(1)).resolves.toEqual([]);
    });

    it('propaga las canchas cuando el mock responde 200', async () => {
      const courts = [{ id: 2, name: 'Cancha 1' }];
      get.mockResolvedValue(ok(courts));

      await expect(client.getCourts(1)).resolves.toEqual(courts);
    });

    it('envuelve el timeout en AtcUpstreamError', async () => {
      get.mockRejectedValue(timeoutError());

      await expect(client.getCourts(1)).rejects.toBeInstanceOf(
        AtcUpstreamError,
      );
    });
  });

  describe('getClubs', () => {
    // Agregado por Iván Bazán: /clubs nunca devuelve 404 (mock/data/index.js:68 usa `|| []`),
    // así que un 404 acá sería una anomalía real y no debe enmascararse como vacío.
    it('NO enmascara un 404 como vacío: lo reporta como AtcUpstreamError', async () => {
      get.mockRejectedValue(axiosErrorWithStatus(404));

      await expect(client.getClubs('place-1')).rejects.toBeInstanceOf(
        AtcUpstreamError,
      );
    });

    it('propaga los clubes cuando el mock responde 200', async () => {
      const clubs = [{ id: 1, name: 'Club 1' }];
      get.mockResolvedValue(ok(clubs));

      await expect(client.getClubs('place-1')).resolves.toEqual(clubs);
    });
  });

  describe('errores no-404', () => {
    it.each([429, 500, 503])(
      'envuelve el status %i en AtcUpstreamError preservando el status',
      async (status) => {
        get.mockRejectedValue(axiosErrorWithStatus(status));

        await expect(client.getCourts(1)).rejects.toMatchObject({
          name: 'AtcUpstreamError',
          status,
        });
      },
    );

    it('envuelve errores que no son de axios (fallo de red sin response)', async () => {
      get.mockRejectedValue(new Error('socket hang up'));

      await expect(client.getCourts(1)).rejects.toBeInstanceOf(
        AtcUpstreamError,
      );
    });

    it('conserva la causa original para diagnóstico', async () => {
      const original = timeoutError();
      get.mockRejectedValue(original);

      await expect(client.getCourts(1)).rejects.toMatchObject({
        cause: original,
      });
    });
  });

  describe('timeout por request', () => {
    it('aplica un timeout por defecto holgado frente a los 3s de /clubs', async () => {
      get.mockResolvedValue(ok([]));

      await client.getClubs('place-1');

      const [, config] = get.mock.calls[0];
      expect(config.timeout).toBeGreaterThanOrEqual(8000);
    });

    it('respeta ATC_HTTP_TIMEOUT_MS cuando está configurado', async () => {
      client = buildClient({ ATC_HTTP_TIMEOUT_MS: '1500' });
      get.mockResolvedValue(ok([]));

      await client.getClubs('place-1');

      const [, config] = get.mock.calls[0];
      expect(config.timeout).toBe(1500);
    });

    it('aplica el timeout a las tres operaciones', async () => {
      get.mockResolvedValue(ok([]));

      await client.getClubs('place-1');
      await client.getCourts(1);
      await client.getAvailableSlots(1, 2, moment('2022-08-19').toDate());

      for (const [, config] of get.mock.calls) {
        expect(config.timeout).toBe(8000);
      }
    });
  });
});

import { ConfigService } from '@nestjs/config';

import { InMemoryCacheStore } from '../cache/in-memory-cache.store';
import { CachedAlquilaTuCanchaClient } from './cached-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

describe('CachedAlquilaTuCanchaClient', () => {
  // ConfigService falso que devuelve siempre el TTL indicado.
  const configWithTtl = (ttlSeconds: number) =>
    ({ get: () => ttlSeconds } as unknown as ConfigService);

  // Crea el cache usando el store en memoria real (es solo un Map).
  const buildCache = (
    httpClient: HTTPAlquilaTuCanchaClient,
    ttlSeconds: number,
  ) =>
    new CachedAlquilaTuCanchaClient(
      httpClient,
      new InMemoryCacheStore(),
      configWithTtl(ttlSeconds),
    );

  // Deja correr los microtasks pendientes (los refrescos en segundo plano).
  const flushBackground = () =>
    new Promise<void>((resolve) => setImmediate(() => resolve()));

  it('cachea la respuesta y no vuelve a llamar al mock dentro del TTL', async () => {
    const httpClient = {
      getClubs: jest.fn().mockResolvedValue([{ id: 1 }]),
    } as unknown as HTTPAlquilaTuCanchaClient;
    const cached = buildCache(httpClient, 60);

    const first = await cached.getClubs('place-1');
    const second = await cached.getClubs('place-1');

    expect(first).toEqual([{ id: 1 }]);
    expect(second).toEqual([{ id: 1 }]);
    // El mock se consultó una sola vez, la segunda salió del cache (vigente).
    expect(httpClient.getClubs).toHaveBeenCalledTimes(1);
  });

  it('sirve el valor vencido al instante y lo refresca en segundo plano', async () => {
    const httpClient = {
      getClubs: jest
        .fn()
        .mockResolvedValueOnce([{ id: 1 }]) // carga inicial
        .mockResolvedValue([{ id: 2 }]), // refresco en segundo plano
    } as unknown as HTTPAlquilaTuCanchaClient;
    // TTL 0 => toda entrada está vencida al momento de leerla.
    const cached = buildCache(httpClient, 0);

    await cached.getClubs('place-1'); // carga inicial (bloqueante)
    const second = await cached.getClubs('place-1'); // vencida: sirve viejo YA + refresca

    // Devolvió el valor viejo sin esperar el refresco.
    expect(second).toEqual([{ id: 1 }]);

    await flushBackground();
    const third = await cached.getClubs('place-1');
    // Ya quedó refrescado con el valor nuevo.
    expect(third).toEqual([{ id: 2 }]);
  });

  it('ante una caída del mock sigue sirviendo el último valor cacheado', async () => {
    const httpClient = {
      getClubs: jest
        .fn()
        .mockResolvedValueOnce([{ id: 1 }]) // carga inicial ok
        .mockRejectedValue(new Error('mock caído')), // el refresco falla
    } as unknown as HTTPAlquilaTuCanchaClient;
    const cached = buildCache(httpClient, 0);

    await cached.getClubs('place-1');
    const second = await cached.getClubs('place-1'); // sirve viejo + refresco (falla)

    expect(second).toEqual([{ id: 1 }]);
    await flushBackground();
    const third = await cached.getClubs('place-1');
    // Se conserva el valor viejo pese al fallo del refresco.
    expect(third).toEqual([{ id: 1 }]);
  });

  it('tras invalidar, sigue sirviendo el valor viejo y lo refresca en segundo plano', async () => {
    const httpClient = {
      getAvailableSlots: jest
        .fn()
        .mockResolvedValueOnce([{ id: 'viejo' }])
        .mockResolvedValue([{ id: 'nuevo' }]),
    } as unknown as HTTPAlquilaTuCanchaClient;
    // TTL largo: la única causa de "stale" será la invalidación.
    const cached = buildCache(httpClient, 3600);
    const date = new Date('2026-07-05');

    await cached.getAvailableSlots(1, 2, date); // carga inicial
    cached.invalidateCourtSlots(1, 2); // llega un evento -> marca vencido

    const afterInvalidate = await cached.getAvailableSlots(1, 2, date);
    // Sirve el valor viejo al instante (no bloquea al usuario).
    expect(afterInvalidate).toEqual([{ id: 'viejo' }]);

    await flushBackground();
    const refreshed = await cached.getAvailableSlots(1, 2, date);
    expect(refreshed).toEqual([{ id: 'nuevo' }]);
  });
});

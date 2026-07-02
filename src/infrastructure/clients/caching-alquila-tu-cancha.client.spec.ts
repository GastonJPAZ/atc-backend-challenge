import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CachePort } from '../../domain/ports/cache.port';
import { InMemoryCache } from '../cache/in-memory-cache.service';
import { SlidingWindowRateLimiter } from '../rate-limit/rate-limiter';
import {
  CachingAlquilaTuCanchaClient,
  CachingClientOptions,
} from './caching-alquila-tu-cancha.client';

import { buildClub } from '../../../test/builders';

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
};

const options: CachingClientOptions = {
  freshTtlSeconds: 60,
  staleTtlSeconds: 7 * 24 * 60 * 60,
  requestTimeoutMs: 10_000,
  acquireTimeoutMs: 10_000,
  cacheTimeoutMs: 1_000,
  retries: 1,
};

describe('CachingAlquilaTuCanchaClient', () => {
  let inner: jest.Mocked<AlquilaTuCanchaClient>;
  let cache: InMemoryCache;
  let client: CachingAlquilaTuCanchaClient;

  const placeId = 'place-1';

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2022-08-25T10:00:00Z'));
    inner = {
      getClubs: jest.fn(),
      getCourts: jest.fn(),
      getAvailableSlots: jest.fn(),
    };
    cache = new InMemoryCache();
    client = new CachingAlquilaTuCanchaClient(
      inner,
      cache,
      new SlidingWindowRateLimiter(1000, 60_000),
      options,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('fetches from upstream on a cold miss and serves the cache afterwards', async () => {
    const clubs = [buildClub({ id: 1 })];
    inner.getClubs.mockResolvedValue(clubs);

    const first = await client.getClubs(placeId);
    const second = await client.getClubs(placeId);

    expect(first).toEqual(clubs);
    expect(second).toEqual(clubs);
    expect(inner.getClubs).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent cold misses into a single upstream call', async () => {
    inner.getClubs.mockResolvedValue([buildClub({ id: 1 })]);

    const [a, b] = await Promise.all([
      client.getClubs(placeId),
      client.getClubs(placeId),
    ]);

    expect(a).toEqual(b);
    expect(inner.getClubs).toHaveBeenCalledTimes(1);
  });

  it('serves stale data and revalidates in the background after the fresh TTL', async () => {
    inner.getClubs.mockResolvedValueOnce([buildClub({ id: 1, name: 'old' })]);
    await client.getClubs(placeId);

    jest.advanceTimersByTime((options.freshTtlSeconds + 1) * 1000);
    inner.getClubs.mockResolvedValueOnce([buildClub({ id: 1, name: 'new' })]);

    const served = await client.getClubs(placeId);
    expect(served).toEqual([buildClub({ id: 1, name: 'old' })]);

    await flushMicrotasks();
    expect(inner.getClubs).toHaveBeenCalledTimes(2);

    const afterReval = await client.getClubs(placeId);
    expect(afterReval).toEqual([buildClub({ id: 1, name: 'new' })]);
  });

  it('keeps serving stale data when background revalidation fails', async () => {
    inner.getClubs.mockResolvedValueOnce([buildClub({ id: 1, name: 'old' })]);
    await client.getClubs(placeId);

    jest.advanceTimersByTime((options.freshTtlSeconds + 1) * 1000);
    inner.getClubs.mockRejectedValue(new Error('mock down'));

    const served = await client.getClubs(placeId);
    await flushMicrotasks();

    expect(served).toEqual([buildClub({ id: 1, name: 'old' })]);
    expect(inner.getClubs).toHaveBeenCalledTimes(2);
  });

  it('falls back to an empty result when a cold miss fails every attempt', async () => {
    inner.getClubs.mockRejectedValue(new Error('mock down'));

    const result = await client.getClubs(placeId);

    expect(result).toEqual([]);
    expect(inner.getClubs).toHaveBeenCalledTimes(2);
  });

  it('does not retry after a request times out', async () => {
    inner.getClubs.mockImplementation(
      (_placeId, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );

    const pending = client.getClubs(placeId);
    await flushMicrotasks();
    jest.advanceTimersByTime(options.requestTimeoutMs + 1);
    const result = await pending;

    expect(result).toEqual([]);
    expect(inner.getClubs).toHaveBeenCalledTimes(1);
  });

  it('treats a slow cache read as a miss and falls through to upstream', async () => {
    const slowCache: CachePort = {
      get: jest.fn().mockReturnValue(new Promise(() => undefined)),
      set: jest.fn().mockResolvedValue(undefined),
      del: jest.fn().mockResolvedValue(undefined),
      delByPrefix: jest.fn().mockResolvedValue(undefined),
    };
    const clientWithSlowCache = new CachingAlquilaTuCanchaClient(
      inner,
      slowCache,
      new SlidingWindowRateLimiter(1000, 60_000),
      options,
    );
    inner.getClubs.mockResolvedValue([buildClub({ id: 1 })]);

    const pending = clientWithSlowCache.getClubs(placeId);
    jest.advanceTimersByTime(options.cacheTimeoutMs + 1);
    const result = await pending;

    expect(result).toEqual([buildClub({ id: 1 })]);
    expect(inner.getClubs).toHaveBeenCalledTimes(1);
  });
});

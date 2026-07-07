import { InMemoryCacheClient } from './in-memory-cache.client';

describe('InMemoryCacheClient', () => {
  let cache: InMemoryCacheClient;

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    cache = new InMemoryCacheClient();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stores and retrieves values', async () => {
    await cache.set('key', { a: 1 });
    expect(await cache.get('key')).toEqual({ a: 1 });
  });

  it('returns undefined for missing keys', async () => {
    expect(await cache.get('missing')).toBeUndefined();
  });

  it('expires values after their TTL', async () => {
    await cache.set('key', 'value', 1000);

    jest.advanceTimersByTime(999);
    expect(await cache.get('key')).toBe('value');

    jest.advanceTimersByTime(2);
    expect(await cache.get('key')).toBeUndefined();
  });

  it('keeps values without TTL forever', async () => {
    await cache.set('key', 'value');
    jest.advanceTimersByTime(1_000_000_000);
    expect(await cache.get('key')).toBe('value');
  });

  it('deletes keys', async () => {
    await cache.set('a', 1);
    await cache.set('b', 2);
    await cache.del('a', 'b');
    expect(await cache.get('a')).toBeUndefined();
    expect(await cache.get('b')).toBeUndefined();
  });

  it('lists keys by prefix, skipping expired entries', async () => {
    await cache.set('slots:1:10:2022-12-05', []);
    await cache.set('slots:1:10:2022-12-06', [], 1000);
    await cache.set('slots:1:99:2022-12-05', []);
    await cache.set('courts:1', []);

    jest.advanceTimersByTime(1001);

    const keys = await cache.keys('slots:1:10:');
    expect(keys).toEqual(['slots:1:10:2022-12-05']);
  });
});

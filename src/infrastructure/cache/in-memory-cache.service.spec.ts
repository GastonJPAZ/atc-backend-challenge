import { InMemoryCache } from './in-memory-cache.service';

describe('InMemoryCache', () => {
  let cache: InMemoryCache;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2022-08-25T10:00:00Z'));
    cache = new InMemoryCache();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stores and retrieves a value', async () => {
    await cache.set('k', { a: 1, list: [1, 2] });

    expect(await cache.get('k')).toEqual({ a: 1, list: [1, 2] });
  });

  it('returns null on a miss', async () => {
    expect(await cache.get('missing')).toBeNull();
  });

  it('keeps a value within its TTL', async () => {
    await cache.set('k', 'v', 60);

    jest.advanceTimersByTime(59_000);

    expect(await cache.get('k')).toBe('v');
  });

  it('expires a value after its TTL', async () => {
    await cache.set('k', 'v', 60);

    jest.advanceTimersByTime(61_000);

    expect(await cache.get('k')).toBeNull();
  });

  it('treats a missing TTL as no expiry', async () => {
    await cache.set('k', 'v');

    jest.advanceTimersByTime(24 * 60 * 60_000);

    expect(await cache.get('k')).toBe('v');
  });

  it('deletes a single key', async () => {
    await cache.set('k', 'v');

    await cache.del('k');

    expect(await cache.get('k')).toBeNull();
  });

  it('deletes only keys matching a prefix', async () => {
    await cache.set('slots:1:2:2022-08-25', 'a');
    await cache.set('slots:1:3:2022-08-25', 'b');
    await cache.set('courts:1', 'c');

    await cache.delByPrefix('slots:1:');

    expect(await cache.get('slots:1:2:2022-08-25')).toBeNull();
    expect(await cache.get('slots:1:3:2022-08-25')).toBeNull();
    expect(await cache.get('courts:1')).toBe('c');
  });
});

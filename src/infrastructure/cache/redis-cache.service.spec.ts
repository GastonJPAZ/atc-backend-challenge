import { Redis } from 'ioredis';

import { RedisCache } from './redis-cache.service';

import IoRedisMock = require('ioredis-mock');

describe('RedisCache', () => {
  let redis: any;
  let cache: RedisCache;

  beforeEach(() => {
    redis = new IoRedisMock();
    cache = new RedisCache(redis as Redis);
  });

  afterEach(async () => {
    await redis.flushall();
  });

  it('serializes and returns stored objects', async () => {
    await cache.set('k', { a: 1, list: [1, 2] });

    expect(await cache.get('k')).toEqual({ a: 1, list: [1, 2] });
  });

  it('returns null on a miss', async () => {
    expect(await cache.get('missing')).toBeNull();
  });

  it('sets a TTL when provided', async () => {
    await cache.set('k', 'v', 60);

    expect(await redis.ttl('k')).toBeGreaterThan(0);
  });

  it('stores without expiry when no TTL is given', async () => {
    await cache.set('k', 'v');

    expect(await redis.ttl('k')).toBe(-1);
  });

  it('deletes a single key', async () => {
    await cache.set('k', 'v');

    await cache.del('k');

    expect(await cache.get('k')).toBeNull();
  });

  it('deletes only keys matching a prefix via scan', async () => {
    await cache.set('slots:1:2:2022-08-25', 'a');
    await cache.set('slots:1:3:2022-08-25', 'b');
    await cache.set('courts:1', 'c');

    await cache.delByPrefix('slots:1:');

    expect(await cache.get('slots:1:2:2022-08-25')).toBeNull();
    expect(await cache.get('slots:1:3:2022-08-25')).toBeNull();
    expect(await cache.get('courts:1')).toBe('c');
  });
});

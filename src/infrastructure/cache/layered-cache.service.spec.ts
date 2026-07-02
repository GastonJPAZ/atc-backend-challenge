import { CachePort } from '../../domain/ports/cache.port';
import { InMemoryCache } from './in-memory-cache.service';
import { LayeredCache } from './layered-cache.service';

describe('LayeredCache', () => {
  let l1: InMemoryCache;
  let l2: jest.Mocked<CachePort>;
  let cache: LayeredCache;

  beforeEach(() => {
    l1 = new InMemoryCache();
    l2 = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      del: jest.fn().mockResolvedValue(undefined),
      delByPrefix: jest.fn().mockResolvedValue(undefined),
    };
    cache = new LayeredCache(l1, l2, 10);
  });

  it('serves from L1 without touching L2 on a local hit', async () => {
    await l1.set('k', 'local');

    expect(await cache.get('k')).toBe('local');
    expect(l2.get).not.toHaveBeenCalled();
  });

  it('falls through to L2 on an L1 miss and populates L1', async () => {
    l2.get.mockResolvedValue('remote');

    expect(await cache.get('k')).toBe('remote');
    expect(await l1.get('k')).toBe('remote');
  });

  it('returns null when both layers miss', async () => {
    expect(await cache.get('k')).toBeNull();
  });

  it('writes to both layers on set, capping the L1 ttl', async () => {
    await cache.set('k', 'v', 100);

    expect(await l1.get('k')).toBe('v');
    expect(l2.set).toHaveBeenCalledWith('k', 'v', 100);
  });

  it('still serves from L1 when L2 is down', async () => {
    await l1.set('k', 'local');
    l2.get.mockRejectedValue(new Error('redis down'));

    expect(await cache.get('k')).toBe('local');
  });

  it('returns null without throwing when L2 fails on an L1 miss', async () => {
    l2.get.mockRejectedValue(new Error('redis down'));

    expect(await cache.get('k')).toBeNull();
  });

  it('still writes to L1 when L2 set fails', async () => {
    l2.set.mockRejectedValue(new Error('redis down'));

    await cache.set('k', 'v');

    expect(await l1.get('k')).toBe('v');
  });

  it('deletes from both layers', async () => {
    await l1.set('k', 'v');

    await cache.del('k');

    expect(await l1.get('k')).toBeNull();
    expect(l2.del).toHaveBeenCalledWith('k');
  });
});

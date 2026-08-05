import { InMemoryCacheClient } from './in-memory-cache.client';

describe('InMemoryCacheClient', () => {
  let cache: InMemoryCacheClient;

  beforeEach(() => {
    cache = new InMemoryCacheClient();
  });

  describe('getStale', () => {
    it('returns value when entry is fresh', async () => {
      await cache.set('key', 'value', 60_000);
      expect(await cache.getStale('key')).toBe('value');
    });

    it('returns value even when entry is expired', async () => {
      await cache.set('key', 'stale-value', 1);
      await new Promise((r) => setTimeout(r, 10));
      // get() returns null (expired), but getStale() preserves the value for SWR
      expect(await cache.get('key')).toBeNull();
      expect(await cache.getStale('key')).toBe('stale-value');
    });

    it('returns null when key was never set', async () => {
      expect(await cache.getStale('nonexistent')).toBeNull();
    });

    it('returns null after explicit delete()', async () => {
      await cache.set('key', 'value');
      await cache.delete('key');
      expect(await cache.getStale('key')).toBeNull();
    });
  });

  describe('get', () => {
    it('returns null when TTL has expired but keeps entry for getStale', async () => {
      await cache.set('key', 'value', 1);
      await new Promise((r) => setTimeout(r, 10));
      expect(await cache.get('key')).toBeNull();
      // Entry is kept in store for stale reads — not evicted on get()
      expect(await cache.getStale('key')).toBe('value');
    });

    it('returns value when entry is fresh', async () => {
      await cache.set('key', 42, 60_000);
      expect(await cache.get('key')).toBe(42);
    });
  });
});

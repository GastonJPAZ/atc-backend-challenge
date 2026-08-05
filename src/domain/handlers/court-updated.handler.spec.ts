import { CourtUpdatedEvent } from '../events/court-updated.event';
import { CacheClient } from '../ports/cache.client';
import { CourtUpdatedHandler } from './court-updated.handler';

describe('CourtUpdatedHandler', () => {
  let handler: CourtUpdatedHandler;
  let cache: FakeCacheClient;

  beforeEach(() => {
    cache = new FakeCacheClient();
    handler = new CourtUpdatedHandler(cache);
  });

  it('invalidates courts cache for the club', async () => {
    await cache.set('courts:1', [{ id: 10 }]);
    await cache.set('courts:2', [{ id: 20 }]); // different club — must stay

    await handler.handle(new CourtUpdatedEvent(1, 10, ['attributes']));

    expect(await cache.get('courts:1')).toBeNull();
    expect(await cache.get('courts:2')).not.toBeNull();
  });
});

class FakeCacheClient implements CacheClient {
  private store = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | null> {
    return (this.store.get(key) as T) ?? null;
  }
  async getStale<T>(key: string): Promise<T | null> {
    return (this.store.get(key) as T) ?? null;
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
  async deleteByPrefix(prefix: string): Promise<void> {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }
}

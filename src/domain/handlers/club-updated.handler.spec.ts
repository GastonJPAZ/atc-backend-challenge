import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CacheClient } from '../ports/cache.client';
import { ClubUpdatedHandler } from './club-updated.handler';

describe('ClubUpdatedHandler', () => {
  let handler: ClubUpdatedHandler;
  let cache: FakeCacheClient;

  beforeEach(() => {
    cache = new FakeCacheClient();
    handler = new ClubUpdatedHandler(cache);
  });

  it('invalidates clubs cache when club is updated', async () => {
    await cache.set('club-place:1', '123');
    await cache.set('clubs:123', [{ id: 1 }]);

    await handler.handle(new ClubUpdatedEvent(1, ['attributes']));

    expect(await cache.get('clubs:123')).toBeNull();
  });

  it('does nothing to clubs cache if reverse index is missing', async () => {
    await handler.handle(new ClubUpdatedEvent(99, ['attributes']));
    // no error thrown
  });

  it('invalidates slots by prefix when openhours changes', async () => {
    await cache.set('club-place:1', '123');
    await cache.set('slots:1:10:2022-12-05', []);
    await cache.set('slots:1:11:2022-12-05', []);
    await cache.set('slots:2:10:2022-12-05', []); // different club — must stay

    await handler.handle(new ClubUpdatedEvent(1, ['openhours']));

    expect(await cache.get('slots:1:10:2022-12-05')).toBeNull();
    expect(await cache.get('slots:1:11:2022-12-05')).toBeNull();
    expect(await cache.get('slots:2:10:2022-12-05')).not.toBeNull();
  });

  it('does NOT invalidate slots if openhours is not in fields', async () => {
    await cache.set('club-place:1', '123');
    await cache.set('slots:1:10:2022-12-05', []);

    await handler.handle(new ClubUpdatedEvent(1, ['attributes']));

    expect(await cache.get('slots:1:10:2022-12-05')).not.toBeNull();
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

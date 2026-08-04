import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { CacheClient } from '../ports/cache.client';
import { SlotCancelledHandler } from './slot-cancelled.handler';

describe('SlotCancelledHandler', () => {
  let handler: SlotCancelledHandler;
  let cache: FakeCacheClient;

  beforeEach(() => {
    cache = new FakeCacheClient();
    handler = new SlotCancelledHandler(cache);
  });

  it('invalidates slots cache for the specific court and date', async () => {
    await cache.set('slots:1:10:2022-12-05', [{ price: 100 }]);
    await cache.set('slots:1:10:2022-12-06', [{ price: 200 }]); // different date — must stay

    const slot = {
      price: 100,
      duration: 60,
      datetime: '2022-12-05T10:00:00',
      start: '10:00',
      end: '11:00',
      _priority: 1,
    };

    await handler.handle(new SlotAvailableEvent(1, 10, slot));

    expect(await cache.get('slots:1:10:2022-12-05')).toBeNull();
    expect(await cache.get('slots:1:10:2022-12-06')).not.toBeNull();
  });
});

class FakeCacheClient implements CacheClient {
  private store = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | null> {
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

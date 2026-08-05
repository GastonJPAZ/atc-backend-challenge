import { AlquilaTuCanchaClient } from '../ports/aquila-tu-cancha.client';
import { CacheClient } from '../ports/cache.client';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { SlotBookedHandler } from './slot-booked.handler';

const slot = {
  price: 100,
  duration: 60,
  datetime: '2022-12-05T10:00:00',
  start: '10:00',
  end: '11:00',
  _priority: 1,
};

describe('SlotBookedHandler', () => {
  let handler: SlotBookedHandler;
  let cache: FakeCacheClient;
  let atcClient: FakeAtcClient;

  beforeEach(() => {
    cache = new FakeCacheClient();
    atcClient = new FakeAtcClient();
    handler = new SlotBookedHandler(cache, atcClient);
  });

  it('invalidates slots cache for the specific court and date', async () => {
    atcClient.shouldThrow = true; // disable proactive refresh for this test
    await cache.set('slots:1:10:2022-12-05', [{ price: 100 }]);
    await cache.set('slots:1:10:2022-12-06', [{ price: 200 }]); // different date — must stay

    await handler.handle(new SlotBookedEvent(1, 10, slot));

    expect(await cache.get('slots:1:10:2022-12-05')).toBeNull();
    expect(await cache.get('slots:1:10:2022-12-06')).not.toBeNull();
  });

  it('fires a proactive re-fetch after invalidation', async () => {
    atcClient.slots = [{ price: 200, duration: 60, datetime: '', start: '', end: '', _priority: 1 }];

    await handler.handle(new SlotBookedEvent(1, 10, slot));

    // Allow the fire-and-forget promise to settle
    await new Promise((r) => setTimeout(r, 0));

    expect(atcClient.getAvailableSlotsCalls).toBe(1);
    expect(await cache.get('slots:1:10:2022-12-05')).toEqual(atcClient.slots);
  });

  it('resolves handle() even if proactive re-fetch fails', async () => {
    atcClient.shouldThrow = true;

    await expect(handler.handle(new SlotBookedEvent(1, 10, slot))).resolves.toBeUndefined();

    // Allow the fire-and-forget promise to settle
    await new Promise((r) => setTimeout(r, 0));
  });
});

class FakeAtcClient implements AlquilaTuCanchaClient {
  slots: Slot[] = [];
  getAvailableSlotsCalls = 0;
  shouldThrow = false;

  async getClubs(_placeId: string): Promise<Club[]> { return []; }
  async getCourts(_clubId: number): Promise<Court[]> { return []; }
  async getAvailableSlots(_clubId: number, _courtId: number, _date: Date): Promise<Slot[]> {
    this.getAvailableSlotsCalls++;
    if (this.shouldThrow) throw new Error('API down');
    return this.slots;
  }
}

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

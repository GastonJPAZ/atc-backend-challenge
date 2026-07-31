import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CacheEntry, CachePort } from '../../domain/ports/cache.port';
import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { GetAvailabilityHandler } from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;
  let cache: FakeCachePort;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    cache = new FakeCachePort();
    handler = new GetAvailabilityHandler(client, cache);
  });

  it('returns availability and populates the cache on miss', async () => {
    client.clubs = { 'place-1': [{ id: 1 }] };
    client.courts = { '1': [{ id: 10 }] };
    client.slots = { '1_10_2022-12-05': [] };

    const result = await handler.execute(
      new GetAvailabilityQuery('place-1', moment('2022-12-05').toDate()),
    );

    expect(result).toEqual([{ id: 1, courts: [{ id: 10, available: [] }] }]);
    expect(cache.store.has('clubs:place-1')).toBe(true);
    expect(cache.store.has('courts:1')).toBe(true);
    expect(cache.store.has('slots:1:10:2022-12-05')).toBe(true);
  });

  it('returns cached data on fresh hit without calling the client', async () => {
    const cachedClubs = [{ id: 1 }];
    const cachedCourts = [{ id: 10 }];
    const cachedSlots: Slot[] = [];
    cache.setEntry('clubs:place-1', cachedClubs, true);
    cache.setEntry('courts:1', cachedCourts, true);
    cache.setEntry('slots:1:10:2022-12-05', cachedSlots, true);

    client.clubs = { 'place-1': [{ id: 999 }] };

    const result = await handler.execute(
      new GetAvailabilityQuery('place-1', moment('2022-12-05').toDate()),
    );

    expect(result).toEqual([{ id: 1, courts: [{ id: 10, available: [] }] }]);
    expect(client.getClubsCalls).toBe(0);
  });

  it('serves stale data when refresh fails', async () => {
    cache.setEntry('clubs:place-1', [{ id: 1 }], false);
    cache.setEntry('courts:1', [{ id: 10 }], false);
    cache.setEntry('slots:1:10:2022-12-05', [], false);

    client.shouldFail = true;

    const result = await handler.execute(
      new GetAvailabilityQuery('place-1', moment('2022-12-05').toDate()),
    );

    expect(result).toEqual([{ id: 1, courts: [{ id: 10, available: [] }] }]);
  });

  it('rejects when fetch fails and nothing is cached', async () => {
    client.shouldFail = true;

    await expect(
      handler.execute(
        new GetAvailabilityQuery('place-1', moment('2022-12-05').toDate()),
      ),
    ).rejects.toThrow();
  });

  it('deduplicates concurrent requests for the same key', async () => {
    client.clubs = { 'place-1': [{ id: 1 }] };
    client.courts = { '1': [{ id: 10 }] };
    client.slots = { '1_10_2022-12-05': [] };
    client.delay = 50;

    const query = new GetAvailabilityQuery(
      'place-1',
      moment('2022-12-05').toDate(),
    );
    const [r1, r2] = await Promise.all([
      handler.execute(query),
      handler.execute(query),
    ]);

    expect(r1).toEqual(r2);
    expect(client.getClubsCalls).toBe(1);
  });

  it('passes the expected TTLs to the cache', async () => {
    client.clubs = { 'place-1': [{ id: 1 }] };
    client.courts = { '1': [{ id: 10 }] };
    client.slots = { '1_10_2022-12-05': [] };

    await handler.execute(
      new GetAvailabilityQuery('place-1', moment('2022-12-05').toDate()),
    );

    expect(cache.setCalls).toEqual(
      expect.arrayContaining([
        { key: 'clubs:place-1', freshForSeconds: 86400 },
        { key: 'courts:1', freshForSeconds: 86400 },
        { key: 'slots:1:10:2022-12-05', freshForSeconds: 60 },
        { key: 'club:1:placeId', freshForSeconds: 604800 },
      ]),
    );
  });
});

// --- Fakes ---

class FakeCachePort implements CachePort {
  store = new Map<string, string>();
  setCalls: Array<{ key: string; freshForSeconds: number }> = [];

  setEntry<T>(key: string, value: T, fresh: boolean) {
    const freshUntil = fresh ? Date.now() + 3600000 : 0;
    this.store.set(key, JSON.stringify({ value, freshUntil }));
  }

  async get<T>(key: string): Promise<CacheEntry<T> | null> {
    const raw = this.store.get(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return { value: parsed.value as T, fresh: Date.now() < parsed.freshUntil };
  }

  async set<T>(key: string, value: T, freshForSeconds: number): Promise<void> {
    this.setCalls.push({ key, freshForSeconds });
    this.setEntry(key, value, true);
  }

  async delete(...keys: string[]): Promise<void> {
    for (const k of keys) this.store.delete(k);
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }
}

class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  slots: Record<string, Slot[]> = {};
  shouldFail = false;
  delay = 0;
  getClubsCalls = 0;

  async getClubs(placeId: string): Promise<Club[]> {
    this.getClubsCalls++;
    if (this.shouldFail) throw new Error('mock down');
    if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
    return this.clubs[placeId] ?? [];
  }

  async getCourts(clubId: number): Promise<Court[]> {
    if (this.shouldFail) throw new Error('mock down');
    return this.courts[String(clubId)] ?? [];
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    if (this.shouldFail) throw new Error('mock down');
    const key = `${clubId}_${courtId}_${moment(date).format('YYYY-MM-DD')}`;
    return this.slots[key] ?? [];
  }
}

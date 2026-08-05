import { Logger } from '@nestjs/common';
import * as moment from 'moment';

import { InMemoryCacheClient } from '../../infrastructure/cache/in-memory-cache.client';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CacheClient } from '../../domain/ports/cache.client';
import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { GetAvailabilityHandler } from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;
  let cache: FakeCacheClient;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    cache = new FakeCacheClient();
    handler = new GetAvailabilityHandler(client, cache);
  });

  it('returns the availability', async () => {
    client.clubs = {
      '123': [{
        id: 1,
        permalink: 'test-club',
        name: 'Test Club',
        logo: 'test.png',
        logo_url: 'http://example.com/test.png',
        background: 'bg.jpeg',
        background_url: 'http://example.com/bg.jpeg',
        location: { name: 'Test St 1', city: 'Rosario', lat: '-32.9', lng: '-60.6' },
        zone: {
          id: 20,
          name: 'Rosario',
          full_name: 'Rosario, Santa Fe, Argentina',
          placeid: '123',
          country: { id: 1, name: 'Argentina', iso_code: 'ar' },
        },
        props: { sponsor: false, favorite: false, stars: '5.00', payment: false },
        attributes: [],
        openhours: [{ day_of_week: 1, open_time: 8, close_time: 22, open: true }],
        _priority: 1,
      }],
    };
    client.courts = {
      '1': [{
        id: 1,
        name: 'Cancha 1',
        attributes: { floor: 'synthetic', light: true, roofed: true, beelup: false },
        sports: [],
      }],
    };
    client.slots = {
      '1_1_2022-12-05': [],
    };
    const placeId = '123';
    const date = moment('2022-12-05').toDate();

    const response = await handler.execute(
      new GetAvailabilityQuery(placeId, date),
    );

    expect(response).toEqual([
      expect.objectContaining({
        id: 1,
        courts: [expect.objectContaining({ id: 1, available: [] })],
      }),
    ]);
  });

  it('caches clubs on first call and skips HTTP on second call', async () => {
    client.clubs = { '123': [makeClub(1)] };
    client.courts = { '1': [makeCourt(1)] };
    client.slots = { '1_1_2022-12-05': [] };
    const query = new GetAvailabilityQuery('123', moment('2022-12-05').toDate());

    await handler.execute(query);
    await handler.execute(query);

    expect(client.getClubsCalls).toBe(1);
    expect(client.getCourtsCalls).toBe(1);
    expect(client.getSlotsCalls).toBe(1);
  });

  it('fetches fresh data after cache miss', async () => {
    client.clubs = { '123': [makeClub(1)] };
    client.courts = { '1': [makeCourt(1)] };
    client.slots = { '1_1_2022-12-05': [] };
    const query = new GetAvailabilityQuery('123', moment('2022-12-05').toDate());

    await handler.execute(query);
    expect(client.getClubsCalls).toBe(1);
  });

  it('dispatches getCourts and getAvailableSlots in parallel for multiple clubs', async () => {
    client.clubs = { '123': [makeClub(1), makeClub(2)] };
    client.courts = { '1': [makeCourt(1)], '2': [makeCourt(1)] };
    client.slots = { '1_1_2022-12-05': [], '2_1_2022-12-05': [] };
    const query = new GetAvailabilityQuery('123', moment('2022-12-05').toDate());

    await handler.execute(query);

    expect(client.getCourtsCalls).toBe(2);
    expect(client.getSlotsCalls).toBe(2);
  });

  it('returns [] and logs warn when getClubs throws', async () => {
    client.throwOnGetClubs = true;
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const query = new GetAvailabilityQuery('123', moment('2022-12-05').toDate());

    const result = await handler.execute(query);

    expect(result).toEqual([]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('excludes club and logs warn when getCourts throws', async () => {
    client.clubs = { '123': [makeClub(1), makeClub(2)] };
    client.courts = { '1': [makeCourt(1)] };
    client.slots = { '1_1_2022-12-05': [] };
    client.throwOnGetCourts = new Set([2]);
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const query = new GetAvailabilityQuery('123', moment('2022-12-05').toDate());

    const result = await handler.execute(query);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('returns available:[] and logs warn when getAvailableSlots throws', async () => {
    client.clubs = { '123': [makeClub(1)] };
    client.courts = { '1': [makeCourt(1), makeCourt(2)] };
    client.slots = { '1_1_2022-12-05': [{ price: 100, duration: 60, datetime: '2022-12-05T10:00', start: '10:00', end: '11:00', _priority: 1 }] };
    client.throwOnGetSlots = new Set(['1_2']);
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const query = new GetAvailabilityQuery('123', moment('2022-12-05').toDate());

    const result = await handler.execute(query);

    expect(result[0].courts).toHaveLength(2);
    expect(result[0].courts[0].available).toHaveLength(1);
    expect(result[0].courts[1].available).toEqual([]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('returns null for expired cache entry', async () => {
    const cache = new InMemoryCacheClient();
    await cache.set('k', 'value', 1);
    await new Promise((r) => setTimeout(r, 10));
    expect(await cache.get('k')).toBeNull();
  });

  it('serves stale clubs when upstream fails after TTL expires', async () => {
    const realCache = new InMemoryCacheClient();
    const swr_handler = new GetAvailabilityHandler(client as any, realCache as any);
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

    // Pre-populate cache directly with 1ms TTL so it expires immediately
    const staleClubs = [makeClub(1)];
    await realCache.set('clubs:place1', staleClubs, 1);
    await realCache.set('courts:1', [makeCourt(1)], 60_000);
    await realCache.set('slots:1:1:2022-12-05', [], 60_000);
    await new Promise((r) => setTimeout(r, 10)); // let clubs TTL expire

    // Upstream fails
    client.throwOnGetClubs = true;

    const result = await swr_handler.execute(new GetAvailabilityQuery('place1', new Date('2022-12-05')));

    // Stale clubs served — not empty
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('stale'));
    warnSpy.mockRestore();
  });

  it('serves stale slots when upstream fails after TTL expires', async () => {
    const realCache = new InMemoryCacheClient();
    const swr_handler = new GetAvailabilityHandler(client as any, realCache as any);
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

    const staleSlots = [{ price: 100, duration: 60, datetime: '2022-12-05T10:00', start: '10:00', end: '11:00', _priority: 1 }];

    // Pre-populate cache: clubs/courts fresh, slots with 1ms TTL
    await realCache.set('clubs:place1', [makeClub(1)], 60_000);
    await realCache.set('courts:1', [makeCourt(1)], 60_000);
    await realCache.set('slots:1:1:2022-12-05', staleSlots, 1);
    await new Promise((r) => setTimeout(r, 10)); // let slots TTL expire

    // Upstream fails on slots
    client.throwOnGetSlots = new Set(['1_1']);

    const result = await swr_handler.execute(new GetAvailabilityQuery('place1', new Date('2022-12-05')));

    expect(result[0].courts[0].available).toEqual(staleSlots);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('stale'));
    warnSpy.mockRestore();
  });

  it('caches clubs with 1h TTL and slots with 24h TTL', async () => {
    const client = new FakeAlquilaTuCanchaClient();
    const cache = new FakeCacheClient();
    const handler = new GetAvailabilityHandler(client as any, cache as any);
    const setSpy = jest.spyOn(cache, 'set');

    const club = makeClub(1);
    const court = makeCourt(1);
    const date = new Date('2022-08-25');
    client.clubs['place1'] = [club];
    client.courts[1] = [court];
    client.slots['1_1_2022-08-25'] = [];

    await handler.execute(new GetAvailabilityQuery('place1', date));

    const clubsCall = setSpy.mock.calls.find(([key]) => key.startsWith('clubs:'));
    const slotsCall = setSpy.mock.calls.find(([key]) => key.startsWith('slots:'));
    expect(clubsCall?.[2]).toBe(3_600_000);
    expect(slotsCall?.[2]).toBe(86_400_000);
  });

  it('re-fetches slots from API when cache entry has expired', async () => {
    const client = new FakeAlquilaTuCanchaClient();
    const cache = new InMemoryCacheClient();
    const handler = new GetAvailabilityHandler(client as any, cache as any);

    const club = makeClub(1);
    const court = makeCourt(1);
    const date = new Date('2022-08-25');
    client.clubs['place1'] = [club];
    client.courts[1] = [court];
    client.slots['1_1_2022-08-25'] = [];

    await handler.execute(new GetAvailabilityQuery('place1', date));
    expect(client.getSlotsCalls).toBe(1);

    await cache.set('slots:1:1:2022-08-25', [], 1);
    await new Promise((r) => setTimeout(r, 10));

    await handler.execute(new GetAvailabilityQuery('place1', date));
    expect(client.getSlotsCalls).toBe(2);
  });
});

function makeClub(id: number): Club {
  return {
    id,
    permalink: `club-${id}`,
    name: `Club ${id}`,
    logo: 'logo.png',
    logo_url: 'http://example.com/logo.png',
    background: 'bg.jpeg',
    background_url: 'http://example.com/bg.jpeg',
    location: { name: 'St 1', city: 'Rosario', lat: '-32.9', lng: '-60.6' },
    zone: {
      id: 20,
      name: 'Rosario',
      full_name: 'Rosario, Santa Fe, Argentina',
      placeid: '123',
      country: { id: 1, name: 'Argentina', iso_code: 'ar' },
    },
    props: { sponsor: false, favorite: false, stars: '5.00', payment: false },
    attributes: [],
    openhours: [],
    _priority: 1,
  };
}

function makeCourt(id: number): Court {
  return {
    id,
    name: `Court ${id}`,
    attributes: { floor: 'synthetic', light: true, roofed: true, beelup: false },
    sports: [],
  };
}

class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  slots: Record<string, Slot[]> = {};
  getClubsCalls = 0;
  getCourtsCalls = 0;
  getSlotsCalls = 0;
  throwOnGetClubs = false;
  throwOnGetCourts = new Set<number>();
  throwOnGetSlots = new Set<string>();

  async getClubs(placeId: string): Promise<Club[]> {
    this.getClubsCalls++;
    if (this.throwOnGetClubs) throw new Error('API down');
    return this.clubs[placeId];
  }
  async getCourts(clubId: number): Promise<Court[]> {
    this.getCourtsCalls++;
    if (this.throwOnGetCourts.has(clubId)) throw new Error('API down');
    return this.courts[String(clubId)];
  }
  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    this.getSlotsCalls++;
    if (this.throwOnGetSlots.has(`${clubId}_${courtId}`)) throw new Error('API down');
    return this.slots[
      `${clubId}_${courtId}_${moment(date).format('YYYY-MM-DD')}`
    ];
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
  async set<T>(key: string, value: T, _ttlMs?: number): Promise<void> {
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

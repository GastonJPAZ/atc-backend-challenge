import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { InMemoryCacheClient } from '../../infrastructure/cache/in-memory-cache.client';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { Zone } from '../model/zone';
import {
  AlquilaTuCanchaClient,
  ClientRequestOptions,
} from '../ports/aquila-tu-cancha.client';
import { CacheLookupResult, MetricsPort } from '../ports/metrics.port';
import { AvailabilityService } from './availability.service';

const flush = () =>
  new Promise<void>((resolve) => setImmediate(() => resolve()));

const slotAt = (start: string, end: string, date = '2022-08-20'): Slot => ({
  price: 4000,
  duration: 60,
  datetime: `${date} ${start}`,
  start,
  end,
  _priority: 0,
});

describe('AvailabilityService', () => {
  let service: AvailabilityService;
  let client: FakeAlquilaTuCanchaClient;
  let cache: InMemoryCacheClient;
  let metrics: FakeMetricsPort;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    cache = new InMemoryCacheClient();
    metrics = new FakeMetricsPort();
    service = new AvailabilityService(
      client,
      cache,
      metrics,
      new ConfigService(),
    );
  });

  it('records a cache lookup per resource (miss, then fresh)', async () => {
    client.clubs = { zone1: [{ id: 1 }] };

    await service.getClubs('zone1');
    await service.getClubs('zone1');

    expect(metrics.lookups).toEqual([
      { resource: 'clubs', result: 'miss' },
      { resource: 'clubs', result: 'fresh' },
    ]);
  });

  it('records a stale lookup when the freshness marker expired', async () => {
    client.clubs = { zone1: [{ id: 1 }] };
    await service.getClubs('zone1');
    await cache.del('fresh:clubs:zone1');
    metrics.lookups = [];

    await service.getClubs('zone1');

    expect(metrics.lookups).toEqual([{ resource: 'clubs', result: 'stale' }]);
  });

  it('fetches from the client on cold miss and caches the result', async () => {
    client.clubs = { zone1: [{ id: 1 }] };

    const first = await service.getClubs('zone1');
    const second = await service.getClubs('zone1');

    expect(first).toEqual([{ id: 1 }]);
    expect(second).toEqual([{ id: 1 }]);
    expect(client.totalCalls).toBe(1);
  });

  it('serves stale data immediately and revalidates in background', async () => {
    client.clubs = { zone1: [{ id: 1 }] };
    await service.getClubs('zone1');
    await cache.del('fresh:clubs:zone1');
    client.clubs = { zone1: [{ id: 1 }, { id: 2 }] };

    const stale = await service.getClubs('zone1');
    expect(stale).toEqual([{ id: 1 }]); // respuesta inmediata con lo cacheado

    await flush();
    const refreshed = await service.getClubs('zone1');
    expect(refreshed).toEqual([{ id: 1 }, { id: 2 }]);
    expect(client.totalCalls).toBe(2);
  });

  it('keeps serving stale data when the background refresh fails', async () => {
    client.clubs = { zone1: [{ id: 1 }] };
    await service.getClubs('zone1');
    await cache.del('fresh:clubs:zone1');
    client.failing = true;

    const stale = await service.getClubs('zone1');
    await flush();
    const stillStale = await service.getClubs('zone1');

    expect(stale).toEqual([{ id: 1 }]);
    expect(stillStale).toEqual([{ id: 1 }]);
  });

  it('returns an empty fallback when there is no cache and the client fails', async () => {
    client.failing = true;

    await expect(service.getClubs('zone1')).resolves.toEqual([]);
    await expect(service.getCourts(1)).resolves.toEqual([]);
    await expect(service.getSlots(1, 1, '2022-12-05')).resolves.toEqual([]);
    await expect(service.getZones()).resolves.toEqual([]);
  });

  it('deduplicates concurrent background refreshes for the same key', async () => {
    client.clubs = { zone1: [{ id: 1 }] };
    await service.getClubs('zone1');
    await cache.del('fresh:clubs:zone1');

    await Promise.all([service.getClubs('zone1'), service.getClubs('zone1')]);
    await flush();

    expect(client.totalCalls).toBe(2); // 1 fetch inicial + 1 refresh (no 2)
  });

  it('remembers the clubId to placeId mapping and known places', async () => {
    client.clubs = { zone1: [{ id: 7 }] };

    await service.getClubs('zone1');

    expect(await cache.get('club-place:7')).toBe('zone1');
    expect(await service.getKnownPlaces()).toEqual(['zone1']);
  });

  describe('getAvailability', () => {
    it('returns the availability', async () => {
      client.clubs = { '123': [{ id: 1 }] };
      client.courts = { '1': [{ id: 1 }] };
      client.slots = { '1_1_2022-12-05': [] };
      const placeId = '123';
      const date = moment('2022-12-05').toDate();

      const response = await service.getAvailability(placeId, date);

      expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
    });

    it('serves the second request from cache without calling the mock again', async () => {
      client.clubs = { '123': [{ id: 1 }] };
      client.courts = { '1': [{ id: 1 }] };
      client.slots = { '1_1_2022-12-05': [] };
      const placeId = '123';
      const date = moment('2022-12-05').toDate();

      await service.getAvailability(placeId, date);
      const callsAfterFirst = client.totalCalls;
      const response = await service.getAvailability(placeId, date);

      expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
      expect(client.totalCalls).toBe(callsAfterFirst);
    });

    it('returns an empty list instead of failing when the mock is down and there is no cache', async () => {
      client.failing = true;

      const response = await service.getAvailability(
        '123',
        moment('2022-12-05').toDate(),
      );

      expect(response).toEqual([]);
    });

    it('serves stale data when the mock goes down after the first fetch', async () => {
      client.clubs = { '123': [{ id: 1 }] };
      client.courts = { '1': [{ id: 1 }] };
      client.slots = { '1_1_2022-12-05': [] };
      const placeId = '123';
      const date = moment('2022-12-05').toDate();
      await service.getAvailability(placeId, date);

      client.failing = true;
      // Simula expiración de frescura: los marcadores se borran, el dato queda
      await cache.del('fresh:clubs:123', 'fresh:courts:1');

      const response = await service.getAvailability(placeId, date);

      expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
    });
  });

  describe('onSlotBooked (booking_created)', () => {
    it('removes the booked slot from every cached date of the court', async () => {
      client.slots = {
        '1_10_2022-12-05': [slotAt('09:00', '10:00'), slotAt('10:00', '11:00')],
        '1_10_2022-12-06': [slotAt('09:00', '10:00'), slotAt('10:00', '11:00')],
      };
      await service.getSlots(1, 10, '2022-12-05');
      await service.getSlots(1, 10, '2022-12-06');

      await service.onSlotBooked(1, 10, slotAt('09:00', '10:00'));

      expect(await cache.get('slots:1:10:2022-12-05')).toEqual([
        expect.objectContaining({ start: '10:00' }),
      ]);
      expect(await cache.get('slots:1:10:2022-12-06')).toEqual([
        expect.objectContaining({ start: '10:00' }),
      ]);
      // El parcheo es local: no gasta requests contra el mock
      expect(client.totalCalls).toBe(2);
    });
  });

  describe('onSlotCancelled (booking_cancelled)', () => {
    it('re-inserts the slot ordered by time and marks the key stale', async () => {
      client.slots = {
        '1_10_2022-12-05': [slotAt('10:00', '11:00')],
      };
      await service.getSlots(1, 10, '2022-12-05');

      await service.onSlotCancelled(1, 10, slotAt('09:00', '10:00'));

      expect(await cache.get('slots:1:10:2022-12-05')).toEqual([
        expect.objectContaining({
          start: '09:00',
          datetime: '2022-12-05 09:00',
        }),
        expect.objectContaining({ start: '10:00' }),
      ]);

      // Quedo stale: la proxima lectura revalida contra el mock en background
      const callsBefore = client.totalCalls;
      await service.getSlots(1, 10, '2022-12-05');
      await flush();
      expect(client.totalCalls).toBe(callsBefore + 1);
    });

    it('does not duplicate the slot if the event arrives twice', async () => {
      client.slots = { '1_10_2022-12-05': [slotAt('10:00', '11:00')] };
      await service.getSlots(1, 10, '2022-12-05');

      const slot = slotAt('09:00', '10:00');
      await service.onSlotCancelled(1, 10, slot);
      await service.onSlotCancelled(1, 10, slot);

      const cached = await cache.get<Slot[]>('slots:1:10:2022-12-05');
      expect(cached).toHaveLength(2);
    });
  });

  describe('onCourtUpdated (court_updated)', () => {
    it('marks the courts list stale so it gets revalidated', async () => {
      client.courts = { '1': [{ id: 10, name: 'Cancha 1' }] };
      await service.getCourts(1);
      expect(client.totalCalls).toBe(1);

      await service.onCourtUpdated(1);

      client.courts = { '1': [{ id: 10, name: 'Cancha renombrada' }] };
      const stale = await service.getCourts(1);
      expect(stale).toEqual([{ id: 10, name: 'Cancha 1' }]); // sirve stale ya
      await flush();
      const refreshed = await service.getCourts(1);
      expect(refreshed).toEqual([{ id: 10, name: 'Cancha renombrada' }]);
    });
  });

  describe('onClubUpdated (club_updated)', () => {
    it('invalidates the club slots only when openhours changed', async () => {
      client.clubs = { zone1: [{ id: 1 }] };
      client.slots = { '1_10_2022-12-05': [slotAt('09:00', '10:00')] };
      await service.getClubs('zone1');
      await service.getSlots(1, 10, '2022-12-05');
      const callsSeed = client.totalCalls;

      await service.onClubUpdated(1, ['openhours']);

      // Slots quedaron stale: la proxima lectura dispara revalidacion
      await service.getSlots(1, 10, '2022-12-05');
      await flush();
      expect(client.totalCalls).toBe(callsSeed + 1);
    });

    it('does not touch slots when only cosmetic fields changed', async () => {
      client.clubs = { zone1: [{ id: 1 }] };
      client.slots = { '1_10_2022-12-05': [slotAt('09:00', '10:00')] };
      await service.getClubs('zone1');
      await service.getSlots(1, 10, '2022-12-05');
      const callsSeed = client.totalCalls;

      await service.onClubUpdated(1, ['logo_url']);

      // Slots siguen frescos: leerlos no toca el mock
      await service.getSlots(1, 10, '2022-12-05');
      await flush();
      expect(client.totalCalls).toBe(callsSeed);
    });

    it('marks the clubs list of the club zone stale', async () => {
      client.clubs = { zone1: [{ id: 1, name: 'Club viejo' }] };
      await service.getClubs('zone1');

      await service.onClubUpdated(1, ['attributes']);

      client.clubs = { zone1: [{ id: 1, name: 'Club nuevo' }] };
      await service.getClubs('zone1'); // sirve stale y revalida
      await flush();
      const refreshed = await service.getClubs('zone1');
      expect(refreshed).toEqual([{ id: 1, name: 'Club nuevo' }]);
    });
  });
});

export class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  zones: Zone[] = [];
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  slots: Record<string, Slot[]> = {};
  failing = false;
  totalCalls = 0;

  async getZones(_opts?: ClientRequestOptions): Promise<Zone[]> {
    this.registerCall();
    return this.zones;
  }

  async getClubs(
    placeId: string,
    _opts?: ClientRequestOptions,
  ): Promise<Club[]> {
    this.registerCall();
    return this.clubs[placeId] ?? [];
  }

  async getCourts(
    clubId: number,
    _opts?: ClientRequestOptions,
  ): Promise<Court[]> {
    this.registerCall();
    return this.courts[String(clubId)] ?? [];
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    _opts?: ClientRequestOptions,
  ): Promise<Slot[]> {
    this.registerCall();
    return (
      this.slots[`${clubId}_${courtId}_${moment(date).format('YYYY-MM-DD')}`] ??
      []
    );
  }

  private registerCall(): void {
    this.totalCalls++;
    if (this.failing) {
      throw new Error('mock API is down');
    }
  }
}

export class FakeMetricsPort implements MetricsPort {
  lookups: { resource: string; result: CacheLookupResult }[] = [];

  recordCacheLookup(resource: string, result: CacheLookupResult): void {
    this.lookups.push({ resource, result });
  }
}

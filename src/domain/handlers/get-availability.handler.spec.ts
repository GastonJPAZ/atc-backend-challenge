import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { InMemoryAvailabilityCache } from '../../infrastructure/cache/in-memory-availability-cache';
import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { Zone } from '../model/zone';
import { AlquilaTuCanchaClient } from '../ports/aquila-tu-cancha.client';
import { RequestPriority } from '../ports/request-priority';
import { SlotsRefresher } from '../services/slots-refresher.service';
import { GetAvailabilityHandler } from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;
  let cache: InMemoryAvailabilityCache;

  const buildHandler = (config: Record<string, string> = {}) => {
    client = new FakeAlquilaTuCanchaClient();
    cache = new InMemoryAvailabilityCache();
    const configService = new ConfigService(config);
    handler = new GetAvailabilityHandler(
      client,
      cache,
      new SlotsRefresher(client, cache),
      configService,
    );
  };

  beforeEach(() => buildHandler());

  const query = () =>
    new GetAvailabilityQuery('123', moment('2022-12-05').toDate());

  const seedClient = () => {
    client.clubs = { '123': [{ id: 1 }] };
    client.courts = { '1': [{ id: 1 }] };
    client.slots = { '1_1_2022-12-05': [] };
  };

  it('returns the availability fetching from the client on cache miss', async () => {
    seedClient();

    const response = await handler.execute(query());

    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
    expect(client.calls).toEqual([
      'getClubs:123',
      'getCourts:1',
      'getSlots:1:1:2022-12-05',
    ]);
  });

  it('serves the second identical query from the cache', async () => {
    seedClient();
    await handler.execute(query());
    client.calls = [];

    const response = await handler.execute(query());

    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
    expect(client.calls).toEqual([]);
  });

  it('serves cached data when the client is down', async () => {
    seedClient();
    await handler.execute(query());
    client.failing = true;

    const response = await handler.execute(query());

    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
  });

  it('returns empty availability when nothing is cached and the client is down', async () => {
    seedClient();
    client.failing = true;

    const response = await handler.execute(query());

    expect(response).toEqual([]);
  });

  it('returns partially cached data when the client fails midway', async () => {
    seedClient();
    await handler.execute(query());
    client.clubs['123'] = [{ id: 1 }, { id: 2 }];
    await cache.saveClubs('123', client.clubs['123']);
    client.failing = true;

    const response = await handler.execute(query());

    expect(response).toEqual([
      { id: 1, courts: [{ id: 1, available: [] }] },
      { id: 2, courts: [] },
    ]);
  });

  it('revalidates stale slots in the background', async () => {
    buildHandler({ SLOTS_STALE_SECONDS: '0' });
    seedClient();
    await handler.execute(query());
    client.calls = [];

    await handler.execute(query());
    await flushAsync();

    expect(client.calls).toContain('getSlots:1:1:2022-12-05:background');
  });
});

const flushAsync = () => new Promise(setImmediate);

class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  slots: Record<string, Slot[]> = {};
  calls: string[] = [];
  failing = false;

  async getZones(): Promise<Zone[]> {
    return [];
  }
  async getClubs(placeId: string): Promise<Club[]> {
    this.record(`getClubs:${placeId}`);
    return this.clubs[placeId];
  }
  async getClub(clubId: number): Promise<Club> {
    this.record(`getClub:${clubId}`);
    return { id: clubId };
  }
  async getCourts(clubId: number): Promise<Court[]> {
    this.record(`getCourts:${clubId}`);
    return this.courts[String(clubId)];
  }
  async getCourt(clubId: number, courtId: number): Promise<Court> {
    this.record(`getCourt:${clubId}:${courtId}`);
    return { id: courtId };
  }
  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    priority?: RequestPriority,
  ): Promise<Slot[]> {
    const day = moment(date).format('YYYY-MM-DD');
    const suffix = priority === RequestPriority.BACKGROUND ? ':background' : '';
    this.record(`getSlots:${clubId}:${courtId}:${day}${suffix}`);
    return this.slots[`${clubId}_${courtId}_${day}`];
  }

  private record(call: string): void {
    if (this.failing) {
      this.calls.push(`${call}:failed`);
      throw new Error('mock API is down');
    }
    this.calls.push(call);
  }
}

import * as moment from 'moment';

import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { AvailabilityCache } from '../ports/availability-cache';
import { AlquilaTuCanchaClient } from '../ports/aquila-tu-cancha.client';
import { RequestDeduplicator } from '../ports/request-deduplicator';
import { GetAvailabilityHandler } from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  const date = moment('2022-12-05').toDate();

  it('uses the cache and does not call the mock on the second request', async () => {
    const cache = new FakeAvailabilityCache();
    const client = new FakeAlquilaTuCanchaClient();
    client.clubs = { place: [{ id: 1 }] };
    client.courts = { '1': [{ id: 2 }] };
    client.slots = { '1_2_2022-12-05': [] };
    const handler = new GetAvailabilityHandler(
      client,
      cache,
      new FakeRequestDeduplicator(),
    );
    const query = new GetAvailabilityQuery('place', date);

    await handler.execute(query);
    const response = await handler.execute(query);

    expect(response).toEqual([{ id: 1, courts: [{ id: 2, available: [] }] }]);
    expect(client.getClubs).toHaveBeenCalledTimes(1);
    expect(client.getCourts).toHaveBeenCalledTimes(1);
    expect(client.getAvailableSlots).toHaveBeenCalledTimes(1);
  });

  it('returns stale data when the mock fails', async () => {
    const cache = new FakeAvailabilityCache();
    cache.staleClubs.set('place', [{ id: 1 }]);
    cache.staleCourts.set('1', [{ id: 2 }]);
    cache.staleSlots.set('1_2_2022-12-05', []);
    const client = new FakeAlquilaTuCanchaClient();
    client.shouldFail = true;
    const handler = new GetAvailabilityHandler(
      client,
      cache,
      new FakeRequestDeduplicator(),
    );

    const response = await handler.execute(
      new GetAvailabilityQuery('place', date),
    );

    expect(response).toEqual([{ id: 1, courts: [{ id: 2, available: [] }] }]);
  });
});

class FakeRequestDeduplicator implements RequestDeduplicator {
  deduplicate<T>(_key: string, fn: () => Promise<T>): Promise<T> {
    return fn();
  }
}

class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  slots: Record<string, Slot[]> = {};
  shouldFail = false;
  getClubs = jest.fn(async (placeId: string) => {
    if (this.shouldFail) throw new Error('mock down');
    return this.clubs[placeId];
  });
  getCourts = jest.fn(async (clubId: number) => {
    if (this.shouldFail) throw new Error('mock down');
    return this.courts[String(clubId)];
  });
  getAvailableSlots = jest.fn(
    async (clubId: number, courtId: number, value: Date) => {
      if (this.shouldFail) throw new Error('mock down');
      return this.slots[
        `${clubId}_${courtId}_${moment(value).format('YYYY-MM-DD')}`
      ];
    },
  );
}

class FakeAvailabilityCache implements AvailabilityCache {
  clubs = new Map<string, Club[]>();
  courts = new Map<string, Court[]>();
  slots = new Map<string, Slot[]>();
  staleClubs = new Map<string, Club[]>();
  staleCourts = new Map<string, Court[]>();
  staleSlots = new Map<string, Slot[]>();
  clubPlaces = new Map<string, string>();
  getClubs = async (key: string) => this.clubs.get(key) ?? null;
  getStaleClubs = async (key: string) => this.staleClubs.get(key) ?? null;
  setClubs = async (key: string, value: Club[]) => {
    this.clubs.set(key, value);
    this.staleClubs.set(key, value);
  };
  getCourts = async (key: number) => this.courts.get(String(key)) ?? null;
  getStaleCourts = async (key: number) =>
    this.staleCourts.get(String(key)) ?? null;
  setCourts = async (key: number, value: Court[]) => {
    this.courts.set(String(key), value);
    this.staleCourts.set(String(key), value);
  };
  getSlots = async (clubId: number, courtId: number, value: Date) =>
    this.slots.get(this.slotKey(clubId, courtId, value)) ?? null;
  getStaleSlots = async (clubId: number, courtId: number, value: Date) =>
    this.staleSlots.get(this.slotKey(clubId, courtId, value)) ?? null;
  setSlots = async (
    clubId: number,
    courtId: number,
    value: Date,
    slots: Slot[],
  ) => {
    const key = this.slotKey(clubId, courtId, value);
    this.slots.set(key, slots);
    this.staleSlots.set(key, slots);
  };
  invalidateSlots = async (clubId: number, courtId: number, value: Date) => {
    this.slots.delete(this.slotKey(clubId, courtId, value));
  };
  invalidateCourts = async (clubId: number) => {
    this.courts.delete(String(clubId));
  };
  setClubPlace = async (clubId: number, placeId: string) => {
    this.clubPlaces.set(String(clubId), placeId);
  };
  getClubPlace = async (clubId: number) =>
    this.clubPlaces.get(String(clubId)) ?? null;
  getClubCourtKeys = async (clubId: number) =>
    (this.courts.get(String(clubId)) ?? []).map((court) => String(court.id));
  private slotKey(clubId: number, courtId: number, value: Date) {
    return `${clubId}_${courtId}_${moment(value).format('YYYY-MM-DD')}`;
  }
}

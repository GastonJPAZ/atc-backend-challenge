import { InMemoryAvailabilityCache } from '../../infrastructure/cache/in-memory-availability-cache';
import { ClubUpdatedEvent } from '../events/club-updated.event';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { Zone } from '../model/zone';
import { AlquilaTuCanchaClient } from '../ports/aquila-tu-cancha.client';
import { SlotsRefresher } from '../services/slots-refresher.service';
import { ClubUpdatedHandler } from './club-updated.handler';

describe('ClubUpdatedHandler', () => {
  let handler: ClubUpdatedHandler;
  let cache: InMemoryAvailabilityCache;
  let client: FakeClient;

  beforeEach(() => {
    cache = new InMemoryAvailabilityCache();
    client = new FakeClient();
    handler = new ClubUpdatedHandler(
      client,
      cache,
      new SlotsRefresher(client, cache),
    );
  });

  it('ignores events for clubs that are not cached', async () => {
    await handler.handle(new ClubUpdatedEvent(1, ['logo_url']));

    expect(client.getClubCalls).toEqual(0);
  });

  it('refreshes the cached club data', async () => {
    await cache.saveClubs('place', [{ id: 1, name: 'old' }]);
    client.club = { id: 1, name: 'new' };

    await handler.handle(new ClubUpdatedEvent(1, ['attributes']));

    const cached = await cache.getClubs('place');
    expect(cached?.value).toEqual([{ id: 1, name: 'new' }]);
  });

  it('re-fetches slots of every cached court when open hours change', async () => {
    await cache.saveClubs('place', [{ id: 1 }]);
    await cache.saveCourts(1, [{ id: 10 }, { id: 20 }]);
    client.club = { id: 1 };

    await handler.handle(new ClubUpdatedEvent(1, ['openhours']));
    await flushAsync();

    expect(client.slotsCalls).toHaveLength(2 * 7);
  });

  it('does not touch slots for other updated fields', async () => {
    await cache.saveClubs('place', [{ id: 1 }]);
    await cache.saveCourts(1, [{ id: 10 }]);
    client.club = { id: 1 };

    await handler.handle(new ClubUpdatedEvent(1, ['logo_url']));
    await flushAsync();

    expect(client.slotsCalls).toHaveLength(0);
  });
});

const flushAsync = () => new Promise(setImmediate);

class FakeClient implements AlquilaTuCanchaClient {
  club: Club = { id: 0 };
  getClubCalls = 0;
  slotsCalls: string[] = [];

  async getZones(): Promise<Zone[]> {
    return [];
  }
  async getClubs(): Promise<Club[]> {
    return [];
  }
  async getClub(clubId: number): Promise<Club> {
    this.getClubCalls++;
    return { ...this.club, id: clubId };
  }
  async getCourts(): Promise<Court[]> {
    return [];
  }
  async getCourt(clubId: number, courtId: number): Promise<Court> {
    return { id: courtId };
  }
  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    this.slotsCalls.push(`${clubId}:${courtId}:${date.toISOString()}`);
    return [];
  }
}

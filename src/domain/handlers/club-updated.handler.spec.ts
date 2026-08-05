import { InMemoryCacheAdapter } from '../../infrastructure/cache/in-memory-cache.adapter';
import { ClubUpdatedEvent } from '../events/club-updated.event';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { ClubUpdatedHandler } from './club-updated.handler';

describe('ClubUpdatedHandler', () => {
  let cache: InMemoryCacheAdapter;
  let handler: ClubUpdatedHandler;

  const club: Club = { id: 1 };
  const courts: Court[] = [{ id: 10 }];
  const slot: Slot = {
    price: 100,
    duration: 60,
    datetime: '2022-08-25 10:00',
    start: '10:00',
    end: '11:00',
    _priority: 0,
  };

  beforeEach(async () => {
    cache = new InMemoryCacheAdapter();
    handler = new ClubUpdatedHandler(cache);
    await cache.setClub(club);
    await cache.setCourts(1, courts);
    await cache.setAvailableSlots(1, 10, new Date('2022-08-25'), [slot]);
  });

  it('always invalidates the club itself', async () => {
    await handler.handle(new ClubUpdatedEvent(1, ['logo_url']));

    expect(await cache.getClub(1)).toBeUndefined();
  });

  it('does NOT invalidate courts/availability when openhours did not change', async () => {
    await handler.handle(new ClubUpdatedEvent(1, ['logo_url']));

    expect(await cache.getCourts(1)).toEqual(courts);
    expect(
      await cache.getAvailableSlots(1, 10, new Date('2022-08-25')),
    ).toEqual([slot]);
  });

  it('invalidates courts and all availability when openhours changed', async () => {
    await handler.handle(new ClubUpdatedEvent(1, ['openhours']));

    expect(await cache.getCourts(1)).toBeUndefined();
    expect(
      await cache.getAvailableSlots(1, 10, new Date('2022-08-25')),
    ).toBeUndefined();
  });
});
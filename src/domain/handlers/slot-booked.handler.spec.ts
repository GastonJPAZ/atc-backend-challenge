import { InMemoryCacheAdapter } from '../../infrastructure/cache/in-memory-cache.adapter';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { Slot } from '../model/slot';
import { SlotBookedHandler } from './slot-booked.handler';

describe('SlotBookedHandler', () => {
  let cache: InMemoryCacheAdapter;
  let handler: SlotBookedHandler;

  const slot: Slot = {
    price: 100,
    duration: 60,
    datetime: '2022-08-25 10:00',
    start: '10:00',
    end: '11:00',
    _priority: 0,
  };

  beforeEach(() => {
    cache = new InMemoryCacheAdapter();
    handler = new SlotBookedHandler(cache);
  });

  it('invalidates the cached availability for that club/court/date', async () => {
    const clubId = 1;
    const courtId = 1;
    const date = new Date('2022-08-25');
    await cache.setAvailableSlots(clubId, courtId, date, [slot]);

    expect(await cache.getAvailableSlots(clubId, courtId, date)).toEqual([
      slot,
    ]);

    await handler.handle(new SlotBookedEvent(clubId, courtId, slot));

    expect(
      await cache.getAvailableSlots(clubId, courtId, date),
    ).toBeUndefined();
  });
});
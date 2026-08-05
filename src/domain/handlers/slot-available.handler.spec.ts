import { InMemoryCacheAdapter } from '../../infrastructure/cache/in-memory-cache.adapter';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { Slot } from '../model/slot';
import { SlotAvailableHandler } from './slot-available.handler';

describe('SlotAvailableHandler', () => {
  let cache: InMemoryCacheAdapter;
  let handler: SlotAvailableHandler;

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
    handler = new SlotAvailableHandler(cache);
  });

  it('invalidates the cached availability for that club/court/date', async () => {
    const clubId = 1;
    const courtId = 1;
    const date = new Date('2022-08-25');
    await cache.setAvailableSlots(clubId, courtId, date, [slot]);

    await handler.handle(new SlotAvailableEvent(clubId, courtId, slot));

    expect(
      await cache.getAvailableSlots(clubId, courtId, date),
    ).toBeUndefined();
  });
});
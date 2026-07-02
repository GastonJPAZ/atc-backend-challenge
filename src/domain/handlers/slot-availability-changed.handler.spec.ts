import { CqrsModule, EventBus } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';

import { SlotAvailableEvent } from '../events/slot-available.event';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { CACHE, CachePort } from '../ports/cache.port';
import { SlotAvailabilityChangedHandler } from './slot-availability-changed.handler';

import { buildSlot } from '../../../test/builders';

const fakeCache = (): jest.Mocked<CachePort> => ({
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue(undefined),
  del: jest.fn().mockResolvedValue(undefined),
  delByPrefix: jest.fn().mockResolvedValue(undefined),
});

describe('SlotAvailabilityChangedHandler', () => {
  it('invalidates the court slots when a slot is booked', async () => {
    const cache = fakeCache();
    const handler = new SlotAvailabilityChangedHandler(cache);

    await handler.handle(new SlotBookedEvent(1, 11, buildSlot('10:00')));

    expect(cache.delByPrefix).toHaveBeenCalledWith('slots:1:11:');
  });

  it('invalidates the court slots when a slot is freed', async () => {
    const cache = fakeCache();
    const handler = new SlotAvailabilityChangedHandler(cache);

    await handler.handle(new SlotAvailableEvent(2, 22, buildSlot('10:00')));

    expect(cache.delByPrefix).toHaveBeenCalledWith('slots:2:22:');
  });

  it('invalidates the cache when the event flows through the EventBus', async () => {
    const cache = fakeCache();
    const moduleRef = await Test.createTestingModule({
      imports: [CqrsModule],
      providers: [
        SlotAvailabilityChangedHandler,
        { provide: CACHE, useValue: cache },
      ],
    }).compile();
    await moduleRef.init();

    moduleRef
      .get(EventBus)
      .publish(new SlotBookedEvent(1, 11, buildSlot('10:00')));
    await new Promise<void>((resolve) => setImmediate(() => resolve()));

    expect(cache.delByPrefix).toHaveBeenCalledWith('slots:1:11:');

    await moduleRef.close();
  });
});

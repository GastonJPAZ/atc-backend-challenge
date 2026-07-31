import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CourtUpdatedEvent } from '../events/court-updated.event';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { Slot } from '../model/slot';
import { AvailabilityCacheInvalidator } from '../ports/availability-cache-invalidator';
import { ClubUpdatedHandler } from './club-updated.handler';
import { CourtUpdatedHandler } from './court-updated.handler';
import {
  SlotAvailableHandler,
  SlotBookedHandler,
} from './slot-availability-changed.handlers';

describe('cache invalidation event handlers', () => {
  let cache: jest.Mocked<AvailabilityCacheInvalidator>;

  beforeEach(() => {
    cache = {
      invalidateClub: jest.fn(),
      invalidateCourt: jest.fn(),
      removeBookedSlot: jest.fn(),
      restoreCancelledSlot: jest.fn(),
    };
  });

  it('invalidates club availability only for openhours updates', () => {
    const handler = new ClubUpdatedHandler(cache);

    handler.handle(new ClubUpdatedEvent(1, ['attributes']));
    handler.handle(new ClubUpdatedEvent(2, ['openhours']));

    expect(cache.invalidateClub).toHaveBeenNthCalledWith(1, 1, false);
    expect(cache.invalidateClub).toHaveBeenNthCalledWith(2, 2, true);
  });

  it('invalidates the updated court projection', () => {
    new CourtUpdatedHandler(cache).handle(
      new CourtUpdatedEvent(1, 2, ['name']),
    );

    expect(cache.invalidateCourt).toHaveBeenCalledWith(1, 2);
  });

  it('patches cached slots for booking lifecycle events', () => {
    const slot = { datetime: '2026-07-21 10:00' } as Slot;

    new SlotBookedHandler(cache).handle(new SlotBookedEvent(1, 2, slot));
    new SlotAvailableHandler(cache).handle(new SlotAvailableEvent(1, 2, slot));

    expect(cache.removeBookedSlot).toHaveBeenCalledWith(1, 2, slot);
    expect(cache.restoreCancelledSlot).toHaveBeenCalledWith(1, 2, slot);
  });
});

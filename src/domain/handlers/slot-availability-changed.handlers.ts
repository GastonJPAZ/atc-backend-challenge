import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import {
  AVAILABILITY_CACHE_INVALIDATOR,
  AvailabilityCacheInvalidator,
} from '../ports/availability-cache-invalidator';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  constructor(
    @Inject(AVAILABILITY_CACHE_INVALIDATOR)
    private readonly cache: AvailabilityCacheInvalidator,
  ) {}

  handle(event: SlotBookedEvent): void {
    this.cache.removeBookedSlot(event.clubId, event.courtId, event.slot);
  }
}

@EventsHandler(SlotAvailableEvent)
export class SlotAvailableHandler implements IEventHandler<SlotAvailableEvent> {
  constructor(
    @Inject(AVAILABILITY_CACHE_INVALIDATOR)
    private readonly cache: AvailabilityCacheInvalidator,
  ) {}

  handle(event: SlotAvailableEvent): void {
    this.cache.restoreCancelledSlot(event.clubId, event.courtId, event.slot);
  }
}

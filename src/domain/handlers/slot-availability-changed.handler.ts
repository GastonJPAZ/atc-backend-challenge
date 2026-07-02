import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-available.event';
import { slotsCourtPrefix } from '../ports/cache-keys';
import { CACHE, CachePort } from '../ports/cache.port';

@EventsHandler(SlotBookedEvent, SlotAvailableEvent)
export class SlotAvailabilityChangedHandler
  implements IEventHandler<SlotBookedEvent | SlotAvailableEvent>
{
  constructor(@Inject(CACHE) private readonly cache: CachePort) {}

  async handle(event: SlotBookedEvent | SlotAvailableEvent): Promise<void> {
    await this.cache.delByPrefix(slotsCourtPrefix(event.clubId, event.courtId));
  }
}

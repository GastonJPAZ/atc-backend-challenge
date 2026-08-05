import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(SlotAvailableEvent)
export class SlotAvailableHandler
  implements IEventHandler<SlotAvailableEvent>
{
  private readonly logger = new Logger(SlotAvailableHandler.name);

  constructor(
    @Inject(CACHE_PORT)
    private cache: CachePort,
  ) {}

  async handle(event: SlotAvailableEvent) {
    const date = new Date(event.slot.datetime);
    await this.cache.invalidateAvailableSlots(
      event.clubId,
      event.courtId,
      date,
    );
    this.logger.log(
      `Slot cancelled: club ${event.clubId}, court ${event.courtId}, invalidated availability for ${date.toISOString().slice(0, 10)}`,
    );
  }
}
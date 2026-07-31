import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(@Inject(CACHE_PORT) private readonly cache: CachePort) {}

  async handle(event: SlotBookedEvent) {
    this.logger.log(
      `Slot booked in club ${event.clubId} court ${event.courtId}, invalidating slots`,
    );
    await this.cache.deleteByPrefix(`slots:${event.clubId}:${event.courtId}:`);
  }
}

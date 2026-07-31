import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(SlotAvailableEvent)
export class SlotAvailableHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotAvailableHandler.name);

  constructor(@Inject(CACHE_PORT) private readonly cache: CachePort) {}

  async handle(event: SlotAvailableEvent) {
    this.logger.log(
      `Slot cancelled in club ${event.clubId} court ${event.courtId}, invalidating slots`,
    );
    await this.cache.deleteByPrefix(`slots:${event.clubId}:${event.courtId}:`);
  }
}

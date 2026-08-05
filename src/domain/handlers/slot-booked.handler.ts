import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(
    @Inject(CACHE_PORT)
    private cache: CachePort,
  ) {}

  async handle(event: SlotBookedEvent) {
    const date = new Date(event.slot.datetime);
    await this.cache.invalidateAvailableSlots(
      event.clubId,
      event.courtId,
      date,
    );
    this.logger.log(
      `Slot booked: club ${event.clubId}, court ${event.courtId}, invalidated availability for ${date.toISOString().slice(0, 10)}`,
    );
  }
}
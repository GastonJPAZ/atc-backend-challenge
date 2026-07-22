import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CachedAlquilaTuCanchaClient } from '../../infrastructure/clients/cached-alquila-tu-cancha.client';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';

@EventsHandler(SlotAvailableEvent)
export class SlotAvailableHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotAvailableHandler.name);

  constructor(private readonly cachedClient: CachedAlquilaTuCanchaClient) {}

  handle(event: SlotAvailableEvent) {
    this.cachedClient.invalidateSlots(
      event.clubId,
      event.courtId,
      new Date(event.slot.datetime),
    );
    this.logger.log(
      `Slot cancelled for club ${event.clubId} court ${event.courtId}, cache invalidated`,
    );
  }
}

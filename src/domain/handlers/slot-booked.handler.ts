import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CachedAlquilaTuCanchaClient } from '../../infrastructure/clients/cached-alquila-tu-cancha.client';
import { SlotBookedEvent } from '../events/slot-booked.event';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(private readonly cachedClient: CachedAlquilaTuCanchaClient) {}

  handle(event: SlotBookedEvent) {
    this.cachedClient.invalidateSlots(
      event.clubId,
      event.courtId,
      new Date(event.slot.datetime),
    );
    this.logger.log(
      `Slot booked for club ${event.clubId} court ${event.courtId}, cache invalidated`,
    );
  }
}

import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';

// Reacciona a booking_created/booking_cancelled: invalida la disponibilidad de la cancha.
@EventsHandler(SlotBookedEvent, SlotAvailableEvent)
export class SlotsChangedHandler
  implements IEventHandler<SlotBookedEvent | SlotAvailableEvent>
{
  private readonly logger = new Logger(SlotsChangedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE) private readonly cache: AvailabilityCache,
  ) {}

  handle(event: SlotBookedEvent | SlotAvailableEvent): void {
    this.cache.invalidateCourtSlots(event.clubId, event.courtId);
    this.logger.log(
      `Disponibilidad invalidada: club ${event.clubId}, cancha ${event.courtId}`,
    );
  }
}

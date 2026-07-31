import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';
import { dateOf } from '../utils/slot-date';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE)
    private readonly availabilityCache: AvailabilityCache,
  ) {}

  async handle(event: SlotBookedEvent): Promise<void> {
    const date = dateOf(event.slot);
    this.logger.log(
      `Se ocupó un lugar en la cancha ${event.courtId} (club ${event.clubId}) el ${date} ${event.slot.start}`,
    );

    // Solo caduca la disponibilidad de esa cancha en esa fecha. No hace falta
    // recalcular nada acá: la próxima búsqueda va a pedirle a la mock la
    // disponibilidad ya actualizada.
    await this.availabilityCache.invalidateCourtAvailability(
      event.clubId,
      event.courtId,
      date,
    );
  }
}

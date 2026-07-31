import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE)
    private readonly availabilityCache: AvailabilityCache,
  ) {}

  async handle(event: CourtUpdatedEvent): Promise<void> {
    this.logger.log(
      `Court ${event.courtId} (club ${event.clubId}) updated: ${
        event.fields.join(', ') || 'sin campos'
      }`,
    );

    // Los campos que puede traer este evento (`name`, `attributes`) son
    // estáticos: ninguno cambia la disponibilidad, así que los slots
    // cacheados siguen valiendo.
    await this.availabilityCache.invalidateCourts(event.clubId);
  }
}

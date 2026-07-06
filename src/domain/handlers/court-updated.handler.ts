import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';

// Reacciona a court_updated: invalida el listado de canchas del club.
@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE) private readonly cache: AvailabilityCache,
  ) {}

  handle(event: CourtUpdatedEvent): void {
    this.cache.invalidateCourts(event.clubId);
    this.logger.log(
      `Canchas invalidadas del club ${event.clubId} (cancha ${event.courtId} actualizada)`,
    );
  }
}

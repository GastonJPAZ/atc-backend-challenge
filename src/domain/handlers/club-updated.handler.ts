import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';

// Único campo de club que afecta la disponibilidad.
const OPEN_HOURS_FIELD = 'openhours';

// Reacciona a club_updated: invalida el club y, si cambió el horario, su disponibilidad.
@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE) private readonly cache: AvailabilityCache,
  ) {}

  handle(event: ClubUpdatedEvent): void {
    this.cache.invalidateClubs();

    if (event.fields.includes(OPEN_HOURS_FIELD)) {
      this.cache.invalidateClubSlots(event.clubId);
      this.logger.log(
        `Club ${event.clubId} actualizado (openhours): se invalidó su disponibilidad`,
      );
      return;
    }

    this.logger.log(
      `Club ${event.clubId} actualizado (datos estáticos): se invalidó el listado de clubs`,
    );
  }
}

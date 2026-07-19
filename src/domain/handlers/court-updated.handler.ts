import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);
  constructor(
    @Inject(AVAILABILITY_CACHE) private cache: AvailabilityCache,
    @Inject(ALQUILA_TU_CANCHA_CLIENT) private client: AlquilaTuCanchaClient,
  ) {}

  async handle(event: CourtUpdatedEvent): Promise<void> {
    await this.cache.invalidateCourts(event.clubId);
    try {
      const courts = await this.client.getCourts(event.clubId);
      await this.cache.setCourts(event.clubId, courts);
    } catch (error) {
      this.logger.warn(
        `Could not refresh courts for club ${event.clubId}; stale data retained`,
      );
    }
  }
}

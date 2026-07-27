import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache.port';
import { RequestPriority } from '../ports/request-priority';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly client: AlquilaTuCanchaClient,
    @Inject(AVAILABILITY_CACHE)
    private readonly cache: AvailabilityCache,
  ) {}

  async handle(event: CourtUpdatedEvent): Promise<void> {
    try {
      await this.refreshCourt(event);
    } catch (error) {
      this.logger.warn(
        `Could not refresh court ${event.courtId} of club ${event.clubId}: ${error}`,
      );
    }
  }

  private async refreshCourt(event: CourtUpdatedEvent): Promise<void> {
    const cached = await this.cache.getCourts(event.clubId);
    if (!cached) {
      return;
    }
    const court = await this.client.getCourt(
      event.clubId,
      event.courtId,
      RequestPriority.EVENT,
    );
    const courts = cached.value.map((c) => (c.id === court.id ? court : c));
    await this.cache.saveCourts(event.clubId, courts);
  }
}

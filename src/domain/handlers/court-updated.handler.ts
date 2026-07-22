import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CachedAlquilaTuCanchaClient } from '../../infrastructure/clients/cached-alquila-tu-cancha.client';
import { CourtUpdatedEvent } from '../events/court-updated.event';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(private readonly cachedClient: CachedAlquilaTuCanchaClient) {}

  handle(event: CourtUpdatedEvent) {
    this.cachedClient.invalidateCourts(event.clubId);
    this.logger.log(
      `Court ${event.courtId} of club ${event.clubId} updated, cache invalidated`,
    );
  }
}

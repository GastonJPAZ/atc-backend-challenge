import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CachedAlquilaTuCanchaClient } from '../../infrastructure/clients/cached-alquila-tu-cancha.client';
import { ClubUpdatedEvent } from '../events/club-updated.event';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(private readonly cachedClient: CachedAlquilaTuCanchaClient) {}

  handle(event: ClubUpdatedEvent) {
    this.cachedClient.invalidateClub(event.clubId);
    this.logger.log(`Club ${event.clubId} updated, cache invalidated`);
  }
}

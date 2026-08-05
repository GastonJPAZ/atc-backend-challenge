import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(
    @Inject(CACHE_PORT)
    private cache: CachePort,
  ) {}

  async handle(event: CourtUpdatedEvent) {
    await this.cache.invalidateCourts(event.clubId);
    this.logger.log(
      `Court ${event.courtId} updated (club ${event.clubId}), invalidated courts cache for that club`,
    );
  }
}
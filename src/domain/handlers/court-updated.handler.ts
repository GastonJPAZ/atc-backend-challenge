import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(@Inject(CACHE_PORT) private readonly cache: CachePort) {}

  async handle(event: CourtUpdatedEvent) {
    this.logger.log(
      `Court ${event.courtId} updated in club ${event.clubId}, invalidating courts`,
    );
    await this.cache.delete(`courts:${event.clubId}`);
  }
}

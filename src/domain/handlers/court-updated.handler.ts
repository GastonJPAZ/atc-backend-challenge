import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import { CACHE_CLIENT, CacheClient } from '../ports/cache.client';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  constructor(
    @Inject(CACHE_CLIENT)
    private cache: CacheClient,
  ) {}

  async handle(event: CourtUpdatedEvent) {
    await this.cache.delete(`courts:${event.clubId}`);
  }
}

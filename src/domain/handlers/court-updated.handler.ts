import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import { courtsKey } from '../ports/cache-keys';
import { CACHE, CachePort } from '../ports/cache.port';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  constructor(@Inject(CACHE) private readonly cache: CachePort) {}

  async handle(event: CourtUpdatedEvent): Promise<void> {
    await this.cache.del(courtsKey(event.clubId));
  }
}

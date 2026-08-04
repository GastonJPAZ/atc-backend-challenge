import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CACHE_CLIENT, CacheClient } from '../ports/cache.client';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  constructor(
    @Inject(CACHE_CLIENT)
    private cache: CacheClient,
  ) {}

  async handle(event: ClubUpdatedEvent) {
    const placeId = await this.cache.get<string>(`club-place:${event.clubId}`);
    if (placeId) {
      await this.cache.delete(`clubs:${placeId}`);
    }

    if (event.fields.includes('openhours')) {
      await this.cache.deleteByPrefix(`slots:${event.clubId}:`);
    }
  }
}

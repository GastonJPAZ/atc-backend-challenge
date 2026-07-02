import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { clubsPrefix, slotsClubPrefix } from '../ports/cache-keys';
import { CACHE, CachePort } from '../ports/cache.port';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  constructor(@Inject(CACHE) private readonly cache: CachePort) {}

  async handle(event: ClubUpdatedEvent): Promise<void> {
    await this.cache.delByPrefix(clubsPrefix);
    if (event.fields.includes('openhours')) {
      await this.cache.delByPrefix(slotsClubPrefix(event.clubId));
    }
  }
}

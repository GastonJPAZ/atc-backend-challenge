import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(@Inject(CACHE_PORT) private readonly cache: CachePort) {}

  async handle(event: ClubUpdatedEvent) {
    this.logger.log(
      `Club ${event.clubId} updated, fields: ${event.fields.join(',')}`,
    );

    const reverseEntry = await this.cache.get<string>(
      `club:${event.clubId}:placeId`,
    );

    if (reverseEntry) {
      await this.cache.delete(`clubs:${reverseEntry.value}`);
    }

    if (event.fields.includes('openhours')) {
      await this.cache.deleteByPrefix(`slots:${event.clubId}:`);
    }
  }
}

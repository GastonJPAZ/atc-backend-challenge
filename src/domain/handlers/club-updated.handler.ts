import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService } from '../../redis.service';
import { ClubUpdatedEvent } from '../events/club-updated.event';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(private readonly redisService: RedisService) {}

  async handle(event: ClubUpdatedEvent) {
    this.logger.log(`Club ${event.clubId} updated`);

    const pattern = `availability:*:${event.clubId}:*`;
    try {
      await this.redisService.deleteByPattern(pattern);
      this.logger.log(`Cache invalidated for pattern: ${pattern}`);
    } catch (err) {
      this.logger.error('Error invalidating cache', err);
    }
  }
}

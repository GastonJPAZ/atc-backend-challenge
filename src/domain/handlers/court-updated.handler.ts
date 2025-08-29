import { Injectable, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService } from '../../redis.service';
import { CourtUpdatedEvent } from '../events/court-updated.event';

@EventsHandler(CourtUpdatedEvent)
@Injectable()
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(private readonly redisService: RedisService) {}

  async handle(event: CourtUpdatedEvent) {
    this.logger.log(
      `Court updated for club ${event.clubId}, court ${event.courtId}`,
    );
    const pattern = `availability:*:${event.clubId}:*`;
    try {
      await this.redisService.deleteByPattern(pattern);
      this.logger.log(`Cache invalidated for pattern: ${pattern}`);
    } catch (err) {
      this.logger.error('Error invalidating cache', err);
    }
  }
}

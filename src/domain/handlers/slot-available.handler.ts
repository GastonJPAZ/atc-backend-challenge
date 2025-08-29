import { Injectable, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService } from '../../redis.service';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';

@EventsHandler(SlotAvailableEvent)
@Injectable()
export class SlotAvailableHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotAvailableHandler.name);

  constructor(private readonly redisService: RedisService) {}

  async handle(event: SlotAvailableEvent) {
    this.logger.log(
      `Slot available for club ${event.clubId}, court ${event.courtId}`,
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

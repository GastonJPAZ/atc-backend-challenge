import { Injectable, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService } from '../../redis.service';
import { SlotBookedEvent } from '../events/slot-booked.event';

@EventsHandler(SlotBookedEvent)
@Injectable()
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(private readonly redisService: RedisService) {}

  async handle(event: SlotBookedEvent) {
    this.logger.log(
      `Slot booked for club ${event.clubId}, court ${event.courtId}`,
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

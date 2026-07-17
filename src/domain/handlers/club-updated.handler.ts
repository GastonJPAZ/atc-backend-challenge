import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService } from '../../infrastructure/cache';
import { ClubUpdatedEvent } from '../events/club-updated.event';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  constructor(private redis: RedisService) {}

  async handle(event: ClubUpdatedEvent) {
    if (event.fields.includes('openhours')) {
      await this.redis.delByPattern(`slots:${event.clubId}:*`);
    }
  }
}

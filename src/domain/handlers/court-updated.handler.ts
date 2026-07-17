import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService } from '../../infrastructure/cache';
import { CourtUpdatedEvent } from '../events/court-updated.event';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  constructor(private redis: RedisService) {}

  async handle(event: CourtUpdatedEvent) {
    await this.redis.del(`courts:${event.clubId}`);
  }
}

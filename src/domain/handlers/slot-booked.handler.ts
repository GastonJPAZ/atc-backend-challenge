import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService, SLOTS_TTL } from '../../infrastructure/cache';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { Slot } from '../model/slot';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  constructor(private redis: RedisService) {}

  async handle(event: SlotBookedEvent) {
    const date = event.slot.datetime.split(' ')[0];
    const cacheKey = `slots:${event.clubId}:${event.courtId}:${date}`;
    const slots = await this.redis.get<Slot[]>(cacheKey);
    if (!slots) return;

    const updated = slots.filter((s) => s.start !== event.slot.start);
    await this.redis.set(cacheKey, updated, SLOTS_TTL);
  }
}

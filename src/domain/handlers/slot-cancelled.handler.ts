import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { RedisService, SLOTS_TTL } from '../../infrastructure/cache';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { Slot } from '../model/slot';

@EventsHandler(SlotAvailableEvent)
export class SlotCancelledHandler implements IEventHandler<SlotAvailableEvent> {
  constructor(private redis: RedisService) {}

  async handle(event: SlotAvailableEvent) {
    const date = event.slot.datetime.split(' ')[0];
    const cacheKey = `slots:${event.clubId}:${event.courtId}:${date}`;
    const slots = await this.redis.get<Slot[]>(cacheKey);

    if (slots?.some((s) => s.start === event.slot.start)) return;

    const updated = [...(slots || []), event.slot].sort((a, b) =>
      a.start.localeCompare(b.start),
    );
    await this.redis.set(cacheKey, updated, SLOTS_TTL);
  }
}

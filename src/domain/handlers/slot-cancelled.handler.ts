import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import * as moment from 'moment';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { CACHE_CLIENT, CacheClient } from '../ports/cache.client';

@EventsHandler(SlotAvailableEvent)
export class SlotCancelledHandler implements IEventHandler<SlotAvailableEvent> {
  constructor(
    @Inject(CACHE_CLIENT)
    private cache: CacheClient,
  ) {}

  async handle(event: SlotAvailableEvent) {
    const dateStr = moment(event.slot.datetime).format('YYYY-MM-DD');
    await this.cache.delete(`slots:${event.clubId}:${event.courtId}:${dateStr}`);
  }
}

import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import * as moment from 'moment';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { CACHE_CLIENT, CacheClient } from '../ports/cache.client';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  constructor(
    @Inject(CACHE_CLIENT)
    private cache: CacheClient,
  ) {}

  async handle(event: SlotBookedEvent) {
    const dateStr = moment(event.slot.datetime).format('YYYY-MM-DD');
    await this.cache.delete(`slots:${event.clubId}:${event.courtId}:${dateStr}`);
  }
}

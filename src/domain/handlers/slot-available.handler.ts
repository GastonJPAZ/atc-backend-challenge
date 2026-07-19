import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import * as moment from 'moment';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';

@EventsHandler(SlotAvailableEvent)
export class SlotAvailableHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotAvailableHandler.name);
  constructor(
    @Inject(AVAILABILITY_CACHE) private cache: AvailabilityCache,
    @Inject(ALQUILA_TU_CANCHA_CLIENT) private client: AlquilaTuCanchaClient,
  ) {}

  async handle(event: SlotAvailableEvent): Promise<void> {
    const date = moment(event.slot.datetime).startOf('day').toDate();
    await this.cache.invalidateSlots(event.clubId, event.courtId, date);
    try {
      const slots = await this.client.getAvailableSlots(
        event.clubId,
        event.courtId,
        date,
      );
      await this.cache.setSlots(event.clubId, event.courtId, date, slots);
    } catch (error) {
      this.logger.warn('Could not refresh available slot; stale data retained');
    }
  }
}

import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';
import { dateOf } from '../utils/slot-date';

@EventsHandler(SlotAvailableEvent)
export class SlotCancelledHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotCancelledHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE)
    private readonly availabilityCache: AvailabilityCache,
  ) {}

  async handle(event: SlotAvailableEvent): Promise<void> {
    const date = dateOf(event.slot);
    this.logger.log(
      `Se liberó un lugar en la cancha ${event.courtId} (club ${event.clubId}) el ${date} ${event.slot.start}`,
    );

    await this.availabilityCache.invalidateCourtAvailability(
      event.clubId,
      event.courtId,
      date,
    );
  }
}

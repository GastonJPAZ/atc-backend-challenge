import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotCacheUpdater } from '../services/slot-cache-updater.service';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(private readonly slotCacheUpdater: SlotCacheUpdater) {}

  async handle(event: SlotBookedEvent): Promise<void> {
    try {
      await this.slotCacheUpdater.removeBookedSlot(
        event.clubId,
        event.courtId,
        event.slot,
      );
    } catch (error) {
      this.logger.warn(
        `Could not apply booking for club ${event.clubId} court ${event.courtId}: ${error}`,
      );
    }
  }
}

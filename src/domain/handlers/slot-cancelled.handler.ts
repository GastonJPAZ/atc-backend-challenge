import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { SlotCacheUpdater } from '../services/slot-cache-updater.service';

@EventsHandler(SlotAvailableEvent)
export class SlotCancelledHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotCancelledHandler.name);

  constructor(private readonly slotCacheUpdater: SlotCacheUpdater) {}

  async handle(event: SlotAvailableEvent): Promise<void> {
    try {
      await this.slotCacheUpdater.restoreCancelledSlot(
        event.clubId,
        event.courtId,
        event.slot,
      );
    } catch (error) {
      this.logger.warn(
        `Could not apply cancellation for club ${event.clubId} court ${event.courtId}: ${error}`,
      );
    }
  }
}

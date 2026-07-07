import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { AvailabilityService } from '../services/availability.service';

@EventsHandler(SlotAvailableEvent)
export class SlotCancelledHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotCancelledHandler.name);

  constructor(private readonly availability: AvailabilityService) {}

  async handle(event: SlotAvailableEvent): Promise<void> {
    this.logger.log(
      `Slot ${event.slot.start} freed on court ${event.courtId} of club ${event.clubId}`,
    );
    try {
      await this.availability.onSlotCancelled(
        event.clubId,
        event.courtId,
        event.slot,
      );
    } catch (error) {
      this.logger.error(
        `Failed to restore cancelled slot on court ${event.courtId}: ${
          (error as Error).message
        }`,
      );
    }
  }
}

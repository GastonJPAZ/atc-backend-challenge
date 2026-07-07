import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import { AvailabilityService } from '../services/availability.service';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(private readonly availability: AvailabilityService) {}

  async handle(event: SlotBookedEvent): Promise<void> {
    this.logger.log(
      `Slot ${event.slot.start} booked on court ${event.courtId} of club ${event.clubId}`,
    );
    try {
      await this.availability.onSlotBooked(
        event.clubId,
        event.courtId,
        event.slot,
      );
    } catch (error) {
      this.logger.error(
        `Failed to patch booked slot on court ${event.courtId}: ${
          (error as Error).message
        }`,
      );
    }
  }
}

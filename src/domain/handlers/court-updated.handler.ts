import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import { AvailabilityService } from '../services/availability.service';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(private readonly availability: AvailabilityService) {}

  async handle(event: CourtUpdatedEvent): Promise<void> {
    this.logger.log(
      `Court ${event.courtId} of club ${
        event.clubId
      } updated (fields: ${event.fields.join(', ')})`,
    );
    try {
      await this.availability.onCourtUpdated(event.clubId);
    } catch (error) {
      this.logger.error(
        `Failed to invalidate courts of club ${event.clubId}: ${
          (error as Error).message
        }`,
      );
    }
  }
}

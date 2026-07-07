import { Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { AvailabilityService } from '../services/availability.service';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(private readonly availability: AvailabilityService) {}

  async handle(event: ClubUpdatedEvent): Promise<void> {
    this.logger.log(
      `Club ${event.clubId} updated (fields: ${event.fields.join(', ')})`,
    );
    try {
      await this.availability.onClubUpdated(event.clubId, event.fields);
    } catch (error) {
      this.logger.error(
        `Failed to invalidate cache for club ${event.clubId}: ${
          (error as Error).message
        }`,
      );
    }
  }
}

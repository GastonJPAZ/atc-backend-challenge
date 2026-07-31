import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import {
  AVAILABILITY_CACHE_INVALIDATOR,
  AvailabilityCacheInvalidator,
} from '../ports/availability-cache-invalidator';

@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  private readonly logger = new Logger(CourtUpdatedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE_INVALIDATOR)
    private readonly cache: AvailabilityCacheInvalidator,
  ) {}

  handle(event: CourtUpdatedEvent): void {
    this.cache.invalidateCourt(event.clubId, event.courtId);
    this.logger.log(`Court ${event.courtId} from club ${event.clubId} updated`);
  }
}

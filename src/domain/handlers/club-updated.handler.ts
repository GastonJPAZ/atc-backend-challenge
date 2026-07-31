import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import {
  AVAILABILITY_CACHE_INVALIDATOR,
  AvailabilityCacheInvalidator,
} from '../ports/availability-cache-invalidator';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE_INVALIDATOR)
    private readonly cache: AvailabilityCacheInvalidator,
  ) {}

  handle(event: ClubUpdatedEvent) {
    this.cache.invalidateClub(event.clubId, event.fields.includes('openhours'));
    this.logger.log(`Club ${event.clubId} updated`);
  }
}

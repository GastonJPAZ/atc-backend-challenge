import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache.port';
import { RequestPriority } from '../ports/request-priority';
import { SlotsRefresher } from '../services/slots-refresher.service';
import { nextDays } from '../services/upcoming-dates';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly client: AlquilaTuCanchaClient,
    @Inject(AVAILABILITY_CACHE)
    private readonly cache: AvailabilityCache,
    private readonly slotsRefresher: SlotsRefresher,
  ) {}

  async handle(event: ClubUpdatedEvent): Promise<void> {
    try {
      await this.refreshClub(event);
    } catch (error) {
      this.logger.warn(`Could not refresh club ${event.clubId}: ${error}`);
    }
  }

  private async refreshClub(event: ClubUpdatedEvent): Promise<void> {
    const cached = await this.cache.getClub(event.clubId);
    if (!cached) {
      return;
    }
    const club = await this.client.getClub(event.clubId, RequestPriority.EVENT);
    await this.cache.updateClub(club);

    if (event.fields.includes('openhours')) {
      await this.refreshAvailability(event.clubId);
    }
  }

  private async refreshAvailability(clubId: number): Promise<void> {
    const courts = await this.cache.getCourts(clubId);
    if (!courts) {
      return;
    }
    for (const court of courts.value) {
      for (const date of nextDays()) {
        this.slotsRefresher
          .refreshSlots(clubId, court.id, date, RequestPriority.BACKGROUND)
          .catch(() => undefined);
      }
    }
  }
}

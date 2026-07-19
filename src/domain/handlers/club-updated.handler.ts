import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import * as moment from 'moment';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE) private cache: AvailabilityCache,
    @Inject(ALQUILA_TU_CANCHA_CLIENT) private client: AlquilaTuCanchaClient,
  ) {}

  async handle(event: ClubUpdatedEvent): Promise<void> {
    const placeId = await this.cache.getClubPlace(event.clubId);
    if (placeId) {
      try {
        const clubs = await this.client.getClubs(placeId);
        await this.cache.setClubs(placeId, clubs);
        await Promise.all(
          clubs.map((club) => this.cache.setClubPlace(club.id, placeId)),
        );
      } catch (error) {
        this.logger.warn(
          `Could not refresh club ${event.clubId}; stale data retained`,
        );
      }
    }

    if (!event.fields.includes('openhours')) return;

    let courtIds = await this.cache.getClubCourtKeys(event.clubId);
    try {
      const courts = await this.client.getCourts(event.clubId);
      await this.cache.setCourts(event.clubId, courts);
      courtIds = courts.map((court) => String(court.id));
    } catch (error) {
      if (!courtIds.length) {
        this.logger.warn(`Could not discover courts for club ${event.clubId}`);
        return;
      }
      this.logger.warn(
        `Could not refresh courts for club ${event.clubId}; using cached court index`,
      );
    }

    const today = moment().startOf('day');
    const invalidations: Promise<void>[] = [];
    for (const courtId of courtIds) {
      for (let offset = 0; offset < 7; offset++) {
        invalidations.push(
          this.cache.invalidateSlots(
            event.clubId,
            Number(courtId),
            today.clone().add(offset, 'days').toDate(),
          ),
        );
      }
    }
    await Promise.all(invalidations);
  }
}

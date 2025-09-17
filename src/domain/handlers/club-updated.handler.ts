import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import { CachedAlquilaTuCanchaClient } from 'src/infrastructure/clients/cached-alquila-tu-cancha.client';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { I_CACHE_SERVICE, ICacheService } from '../ports/cache.interface';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(I_CACHE_SERVICE) private cacheService: ICacheService,
    private readonly cachedClient: CachedAlquilaTuCanchaClient,
  ) {}

  async handle(event: ClubUpdatedEvent) {
    this.logger.log(`Club ${event.clubId} updated`);

    if (!this.shouldInvalidateCache(event)) {
      return;
    }

    const placeId = this.cachedClient.getPlaceIdByClubId(event.clubId);
    if (!placeId) {
      return;
    }

    const today = new Date();
    const invalidations: Promise<void>[] = [];

    for (let i = 0; i < 7; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      const dateStr = date.toISOString().split('T')[0];
      invalidations.push(
        this.cacheService.invalidate(`availability:${placeId}:${dateStr}`),
      );
    }

    await Promise.all(invalidations);
  }

  private shouldInvalidateCache(event: ClubUpdatedEvent): boolean {
    return event.fields.includes('openhours');
  }
}

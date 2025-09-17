import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CachedAlquilaTuCanchaClient } from '../../infrastructure/clients/cached-alquila-tu-cancha.client';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { I_CACHE_SERVICE, ICacheService } from '../ports/cache.interface';

@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  private readonly logger = new Logger(SlotBookedHandler.name);

  constructor(
    @Inject(I_CACHE_SERVICE) private cacheService: ICacheService,
    private readonly cachedClient: CachedAlquilaTuCanchaClient,
  ) {}

  async handle(event: SlotBookedEvent) {
    this.logger.log(`Slot ${event.clubId} ${event.courtId} booked`);

    const dateStr = event.slot.datetime.split(' ')[0];
    const { clubId, courtId } = event;

    await this.cacheService.invalidate(`slots:${clubId}:${courtId}:${dateStr}`);

    const placeId = this.cachedClient.getPlaceIdByClubId(clubId);
    if (placeId) {
      await this.cacheService.invalidate(`availability:${placeId}:${dateStr}`);
    }
  }
}

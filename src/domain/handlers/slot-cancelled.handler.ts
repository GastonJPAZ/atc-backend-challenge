import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CachedAlquilaTuCanchaClient } from '../../infrastructure/clients/cached-alquila-tu-cancha.client';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { I_CACHE_SERVICE, ICacheService } from '../ports/cache.interface';

@EventsHandler(SlotAvailableEvent)
export class SlotCancelledHandler implements IEventHandler<SlotAvailableEvent> {
  private readonly logger = new Logger(SlotCancelledHandler.name);

  constructor(
    @Inject(I_CACHE_SERVICE) private cacheService: ICacheService,
    private readonly cachedClient: CachedAlquilaTuCanchaClient,
  ) {}

  async handle(event: SlotAvailableEvent) {
    this.logger.log(`Slot ${event.clubId} ${event.courtId} cancelled`);

    const dateStr = event.slot.datetime.split(' ')[0];
    const { clubId, courtId } = event;

    await this.cacheService.invalidate(`slots:${clubId}:${courtId}:${dateStr}`);

    const placeId = this.cachedClient.getPlaceIdByClubId(clubId);
    if (placeId) {
      await this.cacheService.invalidate(`availability:${placeId}:${dateStr}`);
    }
  }
}

import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(CACHE_PORT)
    private cache: CachePort,
  ) {}

  async handle(event: ClubUpdatedEvent) {
    // Info estática del club (nombre, logo, atributos, etc.) quedó desactualizada en cualquier caso: invalidamos el club.
    await this.cache.invalidateClub(event.clubId);
    
    /*
      openhours puede afectar la disponibilidad: invalidamos también las canchas del club 
      y toda la disponibilidad ya cacheada de ese club, para que se recalcule fresca contra la mock.
    */
    if (event.fields.includes('openhours')) {
      await this.cache.invalidateCourts(event.clubId);
      await this.cache.invalidateAvailableSlotsForClub(event.clubId);
    }

    this.logger.log(
      `Club ${event.clubId} updated (fields: ${event.fields.join(', ')})`,
    );
  }
}
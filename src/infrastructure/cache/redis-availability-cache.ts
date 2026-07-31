import { Inject, Injectable, Logger } from '@nestjs/common';

import { AvailabilityCache } from '../../domain/ports/availability-cache';
import { CACHE_REPOSITORY, CacheRepository } from './cache.repository';
import { cacheKeys } from './cache-keys';

/**
 * Implementa la invalidación sobre el cache.
 *
 * Cada método borra lo mínimo indispensable: las claves están diseñadas para
 * poder apuntar a una cancha y una fecha puntual sin tocar el resto.
 */
@Injectable()
export class RedisAvailabilityCache implements AvailabilityCache {
  private readonly logger = new Logger(RedisAvailabilityCache.name);

  constructor(
    @Inject(CACHE_REPOSITORY) private readonly cache: CacheRepository,
  ) {}

  async invalidateCourtAvailability(
    clubId: number,
    courtId: number,
    date: string,
  ): Promise<void> {
    this.logger.log(
      `Invalido disponibilidad de la cancha ${courtId} (club ${clubId}) para el ${date}`,
    );
    await this.cache.del(cacheKeys.slots(clubId, courtId, date));
  }

  async invalidateClubAvailability(clubId: number): Promise<void> {
    this.logger.log(
      `Invalido la disponibilidad completa del club ${clubId} (cambió el horario de apertura)`,
    );
    await this.cache.delByPattern(cacheKeys.slotsByClub(clubId));
  }

  async invalidateCourts(clubId: number): Promise<void> {
    this.logger.log(`Invalido las canchas del club ${clubId}`);
    await this.cache.del(cacheKeys.courts(clubId));
  }

  async invalidateClub(clubId: number): Promise<void> {
    // El evento trae el clubId pero no la zona, y el listado se cachea por
    // zona: lo resolvemos con el índice inverso que escribe el cliente.
    const placeId = await this.cache.get<string>(cacheKeys.clubZone(clubId));

    if (!placeId) {
      // Nunca se buscó esa zona, o el índice venció. No hay nada que borrar:
      // la próxima búsqueda va a ir al origen igual.
      this.logger.log(
        `Club ${clubId} sin zona indexada, no hay nada que invalidar`,
      );
      return;
    }

    this.logger.log(`Invalido el listado de clubes de la zona ${placeId}`);
    await this.cache.del(cacheKeys.clubs(placeId));
  }
}

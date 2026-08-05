import { Inject, Logger } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import { CACHE_PORT, CachePort } from '../ports/cache.port';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  private readonly logger = new Logger(GetAvailabilityHandler.name);

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(CACHE_PORT)
    private cache: CachePort,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const clubs = await this.getClubs(query.placeId);

    const clubs_with_availability: ClubWithAvailability[] = [];
    for (const club of clubs) {
      const courts = await this.getCourts(club.id);
      const courts_with_availability: ClubWithAvailability['courts'] = [];
      for (const court of courts) {
        const slots = await this.getAvailableSlots(
          club.id,
          court.id,
          query.date,
        );
        courts_with_availability.push({
          ...court,
          available: slots,
        });
      }
      clubs_with_availability.push({
        ...club,
        courts: courts_with_availability,
      });
    }
    return clubs_with_availability;
  }

  private async getClubs(placeId: string): Promise<Club[]> {
    const cachedIds = await this.cache.getClubIdsByPlace(placeId);
    if (cachedIds) {
      const cachedClubs = await Promise.all(
        cachedIds.map((id) => this.cache.getClub(id)),
      );
      if (cachedClubs.every((c): c is Club => c !== undefined)) {
        return cachedClubs;
      }
    }

    try {
      const clubs = await this.alquilaTuCanchaClient.getClubs(placeId);
      await this.cache.setClubIdsByPlace(
        placeId,
        clubs.map((c) => c.id),
      );
      await Promise.all(clubs.map((c) => this.cache.setClub(c)));
      return clubs;
    } catch (err) {
      /*
        Sin cache y sin poder consultar la mock: no hay nada que devolver para esta zona. 
        Preferimos una lista vacía (200 con [] ) antes que tirar el request entero con un 500.
      */
      this.logger.warn(
        `Failed to fetch clubs for placeId ${placeId}, returning empty list. ${err}`,
      );
      return [];
    }
  }

  private async getCourts(clubId: number): Promise<Court[]> {
    const cached = await this.cache.getCourts(clubId);
    if (cached) {
      return cached;
    }

    try {
      const courts = await this.alquilaTuCanchaClient.getCourts(clubId);
      await this.cache.setCourts(clubId, courts);
      return courts;
    } catch (err) {
      this.logger.warn(
        `Failed to fetch courts for club ${clubId}, returning empty list. ${err}`,
      );
      return [];
    }
  }

  private async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const cached = await this.cache.getAvailableSlots(clubId, courtId, date);
    if (cached) {
      return cached;
    }

    try {
      const slots = await this.alquilaTuCanchaClient.getAvailableSlots(
        clubId,
        courtId,
        date,
      );
      await this.cache.setAvailableSlots(clubId, courtId, date, slots);
      return slots;
    } catch (err) {
      // Preferimos mostrar la cancha sin disponibilidad conocida antes que tirar abajo toda la respuesta de búsqueda.
      this.logger.warn(
        `Failed to fetch slots for club ${clubId}, court ${courtId}, returning empty list. ${err}`,
      );
      return [];
    }
  }
}
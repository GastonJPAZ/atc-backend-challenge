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

  private inFlightClubs = new Map<string, Promise<Club[]>>();
  private inFlightCourts = new Map<number, Promise<Court[]>>();
  private inFlightSlots = new Map<string, Promise<Slot[]>>();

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

  //Clubs

  private getClubs(placeId: string): Promise<Club[]> {
    const existing = this.inFlightClubs.get(placeId);
    if (existing) {
      return existing;
    }

    const promise = this.resolveClubs(placeId).finally(() => {
      this.inFlightClubs.delete(placeId);
    });
    this.inFlightClubs.set(placeId, promise);
    return promise;
  }

  private async resolveClubs(placeId: string): Promise<Club[]> {
    const cachedIds = await this.cache.getClubIdsByPlace(placeId);
    if (cachedIds) {
      const cachedClubs = await Promise.all(
        cachedIds.map((id) => this.cache.getClub(id)),
      );
      if (cachedClubs.every((c): c is Club => c !== undefined)) {
        return cachedClubs;
      }
    }
    return this.fetchClubs(placeId);
  }

  private async fetchClubs(placeId: string): Promise<Club[]> {
    try {
      const clubs = await this.alquilaTuCanchaClient.getClubs(placeId);
      await this.cache.setClubIdsByPlace(
        placeId,
        clubs.map((c) => c.id),
      );
      await Promise.all(clubs.map((c) => this.cache.setClub(c)));
      return clubs;
    } catch (err) {
      this.logger.warn(
        `Failed to fetch clubs for placeId ${placeId}, returning empty list. ${err}`,
      );
      return [];
    }
  }

  //Courts

  private getCourts(clubId: number): Promise<Court[]> {
    const existing = this.inFlightCourts.get(clubId);
    if (existing) {
      return existing;
    }

    const promise = this.resolveCourts(clubId).finally(() => {
      this.inFlightCourts.delete(clubId);
    });
    this.inFlightCourts.set(clubId, promise);
    return promise;
  }

  private async resolveCourts(clubId: number): Promise<Court[]> {
    const cached = await this.cache.getCourts(clubId);
    if (cached) {
      return cached;
    }
    return this.fetchCourts(clubId);
  }

  private async fetchCourts(clubId: number): Promise<Court[]> {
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

  //Available slots

  private getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const key = this.slotsInFlightKey(clubId, courtId, date);
    const existing = this.inFlightSlots.get(key);
    if (existing) {
      return existing;
    }

    const promise = this.resolveAvailableSlots(clubId, courtId, date).finally(
      () => {
        this.inFlightSlots.delete(key);
      },
    );
    this.inFlightSlots.set(key, promise);
    return promise;
  }

  private async resolveAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const cached = await this.cache.getAvailableSlots(clubId, courtId, date);
    if (cached) {
      return cached;
    }
    return this.fetchAvailableSlots(clubId, courtId, date);
  }

  private async fetchAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    try {
      const slots = await this.alquilaTuCanchaClient.getAvailableSlots(
        clubId,
        courtId,
        date,
      );
      await this.cache.setAvailableSlots(clubId, courtId, date, slots);
      return slots;
    } catch (err) {
      this.logger.warn(
        `Failed to fetch slots for club ${clubId}, court ${courtId}, returning empty list. ${err}`,
      );
      return [];
    }
  }

  private slotsInFlightKey(clubId: number, courtId: number, date: Date) {
    return `${clubId}:${courtId}:${date.toISOString().slice(0, 10)}`;
  }
}
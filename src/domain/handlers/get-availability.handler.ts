import { Inject } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import * as moment from 'moment';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import {
  REQUEST_DEDUPLICATOR,
  RequestDeduplicator,
} from '../ports/request-deduplicator';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(AVAILABILITY_CACHE)
    private availabilityCache: AvailabilityCache,
    @Inject(REQUEST_DEDUPLICATOR)
    private requestDeduplicator: RequestDeduplicator,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const key = `search:${query.placeId}:${moment(query.date).format(
      'YYYY-MM-DD',
    )}`;
    return this.requestDeduplicator.deduplicate(key, () =>
      this.executeSearch(query),
    );
  }

  private async executeSearch(
    query: GetAvailabilityQuery,
  ): Promise<ClubWithAvailability[]> {
    const clubs = await this.getClubs(query.placeId);
    const clubsWithCourts = await Promise.all(
      clubs.map(async (club) => ({
        club,
        courts: await this.getCourts(club.id),
      })),
    );

    return Promise.all(
      clubsWithCourts.map(async ({ club, courts }) => ({
        ...club,
        courts: await Promise.all(
          courts.map(async (court) => ({
            ...court,
            available: await this.getSlots(club.id, court.id, query.date),
          })),
        ),
      })),
    );
  }

  private async getClubs(placeId: string): Promise<Club[]> {
    const cached = await this.availabilityCache.getClubs(placeId);
    if (cached !== null) return cached;
    try {
      const clubs = await this.alquilaTuCanchaClient.getClubs(placeId);
      await this.availabilityCache.setClubs(placeId, clubs);
      await Promise.all(
        clubs.map((club) =>
          this.availabilityCache.setClubPlace(club.id, placeId),
        ),
      );
      return clubs;
    } catch (error) {
      const stale = await this.availabilityCache.getStaleClubs(placeId);
      if (stale !== null) return stale;
      throw error;
    }
  }

  private async getCourts(clubId: number): Promise<Court[]> {
    const cached = await this.availabilityCache.getCourts(clubId);
    if (cached !== null) return cached;
    try {
      const courts = await this.alquilaTuCanchaClient.getCourts(clubId);
      await this.availabilityCache.setCourts(clubId, courts);
      return courts;
    } catch (error) {
      const stale = await this.availabilityCache.getStaleCourts(clubId);
      if (stale !== null) return stale;
      throw error;
    }
  }

  private async getSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const cached = await this.availabilityCache.getSlots(clubId, courtId, date);
    if (cached !== null) return cached;
    try {
      const slots = await this.alquilaTuCanchaClient.getAvailableSlots(
        clubId,
        courtId,
        date,
      );
      await this.availabilityCache.setSlots(clubId, courtId, date, slots);
      return slots;
    } catch (error) {
      const stale = await this.availabilityCache.getStaleSlots(
        clubId,
        courtId,
        date,
      );
      if (stale !== null) return stale;
      throw error;
    }
  }
}

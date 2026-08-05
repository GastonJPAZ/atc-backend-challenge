import { Inject, Logger } from '@nestjs/common';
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
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import { CACHE_CLIENT, CacheClient } from '../ports/cache.client';

const TTL_1H_MS = 60 * 60 * 1000;
const TTL_24H_MS = 24 * 60 * 60 * 1000;

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  private readonly logger = new Logger(GetAvailabilityHandler.name);

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(CACHE_CLIENT)
    private cache: CacheClient,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const clubs = await this.getClubs(query.placeId);
    if (!clubs.length) return [];

    const dateStr = moment(query.date).format('YYYY-MM-DD');

    const results = await Promise.all(
      clubs.map((club) =>
        this.getClubWithAvailability(club, query.date, dateStr),
      ),
    );

    return results.filter((c): c is ClubWithAvailability => c !== null);
  }

  private async getClubs(placeId: string): Promise<Club[]> {
    const key = `clubs:${placeId}`;
    const cached = await this.cache.get<Club[]>(key);
    if (cached) return cached;

    try {
      const clubs = await this.alquilaTuCanchaClient.getClubs(placeId);
      await this.cache.set(key, clubs, TTL_1H_MS);
      await Promise.all(
        clubs.map((club) =>
          this.cache.set(`club-place:${club.id}`, placeId, TTL_1H_MS),
        ),
      );
      return clubs;
    } catch (err) {
      const stale = await this.cache.getStale<Club[]>(key);
      if (stale) {
        this.logger.warn(`getClubs upstream failed, serving stale for placeId=${placeId}`);
        return stale;
      }
      this.logger.warn(`getClubs failed and no stale data for placeId=${placeId}`, err);
      return [];
    }
  }

  private async getClubWithAvailability(
    club: Club,
    date: Date,
    dateStr: string,
  ): Promise<ClubWithAvailability | null> {
    const courts = await this.getCourts(club.id);
    if (!courts) return null;

    const courtsWithAvailability = await Promise.all(
      courts.map((court) =>
        this.getCourtWithAvailability(club.id, court, date, dateStr),
      ),
    );

    return { ...club, courts: courtsWithAvailability };
  }

  private async getCourts(clubId: number): Promise<Court[] | null> {
    const key = `courts:${clubId}`;
    const cached = await this.cache.get<Court[]>(key);
    if (cached) return cached;

    try {
      const courts = await this.alquilaTuCanchaClient.getCourts(clubId);
      await this.cache.set(key, courts, TTL_1H_MS);
      return courts;
    } catch (err) {
      const stale = await this.cache.getStale<Court[]>(key);
      if (stale) {
        this.logger.warn(`getCourts upstream failed, serving stale for clubId=${clubId}`);
        return stale;
      }
      this.logger.warn(`getCourts failed and no stale data for clubId=${clubId}`, err);
      return null;
    }
  }

  private async getCourtWithAvailability(
    clubId: number,
    court: Court,
    date: Date,
    dateStr: string,
  ): Promise<Court & { available: Slot[] }> {
    const slots = await this.getSlots(clubId, court.id, date, dateStr);
    return { ...court, available: slots };
  }

  private async getSlots(
    clubId: number,
    courtId: number,
    date: Date,
    dateStr: string,
  ): Promise<Slot[]> {
    const key = `slots:${clubId}:${courtId}:${dateStr}`;
    const cached = await this.cache.get<Slot[]>(key);
    if (cached) return cached;

    try {
      const slots = await this.alquilaTuCanchaClient.getAvailableSlots(
        clubId,
        courtId,
        date,
      );
      await this.cache.set(key, slots, TTL_24H_MS);
      return slots;
    } catch (err) {
      const stale = await this.cache.getStale<Slot[]>(key);
      if (stale) {
        this.logger.warn(`getAvailableSlots upstream failed, serving stale for clubId=${clubId} courtId=${courtId}`);
        return stale;
      }
      this.logger.warn(`getAvailableSlots failed and no stale data for clubId=${clubId} courtId=${courtId}`, err);
      return [];
    }
  }
}

import { Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
  CacheEntry,
} from '../ports/availability-cache.port';
import { RequestPriority } from '../ports/request-priority';
import { SlotsRefresher } from '../services/slots-refresher.service';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  private readonly logger = new Logger(GetAvailabilityHandler.name);
  private readonly slotsStaleMs: number;

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(AVAILABILITY_CACHE)
    private cache: AvailabilityCache,
    private slotsRefresher: SlotsRefresher,
    config: ConfigService,
  ) {
    this.slotsStaleMs =
      parseInt(config.get('SLOTS_STALE_SECONDS', '600'), 10) * 1000;
  }

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const dateKey = moment(query.date).format('YYYY-MM-DD');
    const clubs = await this.getClubs(query.placeId);
    return Promise.all(
      clubs.map(async (club) => ({
        ...club,
        courts: await this.getCourtsWithAvailability(
          club.id,
          query.date,
          dateKey,
        ),
      })),
    );
  }

  private async getClubs(placeId: string): Promise<Club[]> {
    const cached = await this.cache.getClubs(placeId);
    if (cached) {
      return cached.value;
    }
    try {
      const clubs = await this.alquilaTuCanchaClient.getClubs(
        placeId,
        RequestPriority.USER,
      );
      await this.cache.saveClubs(placeId, clubs);
      return clubs;
    } catch (error) {
      this.logger.warn(`Could not fetch clubs for ${placeId}: ${error}`);
      return [];
    }
  }

  private async getCourtsWithAvailability(
    clubId: number,
    date: Date,
    dateKey: string,
  ): Promise<ClubWithAvailability['courts']> {
    const courts = await this.getCourts(clubId);
    return Promise.all(
      courts.map(async (court) => ({
        ...court,
        available: await this.getSlots(clubId, court.id, date, dateKey),
      })),
    );
  }

  private async getCourts(clubId: number): Promise<Court[]> {
    const cached = await this.cache.getCourts(clubId);
    if (cached) {
      return cached.value;
    }
    try {
      const courts = await this.alquilaTuCanchaClient.getCourts(
        clubId,
        RequestPriority.USER,
      );
      await this.cache.saveCourts(clubId, courts);
      return courts;
    } catch (error) {
      this.logger.warn(`Could not fetch courts for club ${clubId}: ${error}`);
      return [];
    }
  }

  private async getSlots(
    clubId: number,
    courtId: number,
    date: Date,
    dateKey: string,
  ): Promise<Slot[]> {
    const cached = await this.cache.getSlots(clubId, courtId, dateKey);
    if (cached) {
      this.revalidateIfStale(clubId, courtId, dateKey, cached);
      return cached.value;
    }
    try {
      const slots = await this.alquilaTuCanchaClient.getAvailableSlots(
        clubId,
        courtId,
        date,
        RequestPriority.USER,
      );
      await this.cache.saveSlots(clubId, courtId, dateKey, slots);
      return slots;
    } catch (error) {
      this.logger.warn(
        `Could not fetch slots for club ${clubId} court ${courtId}: ${error}`,
      );
      return [];
    }
  }

  private revalidateIfStale(
    clubId: number,
    courtId: number,
    dateKey: string,
    cached: CacheEntry<Slot[]>,
  ): void {
    if (Date.now() - cached.storedAt < this.slotsStaleMs) {
      return;
    }
    this.slotsRefresher
      .refreshSlots(clubId, courtId, dateKey, RequestPriority.BACKGROUND)
      .catch(() => undefined);
  }
}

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
import { CACHE_PORT, CacheEntry, CachePort } from '../ports/cache.port';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  private readonly logger = new Logger(GetAvailabilityHandler.name);
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(CACHE_PORT)
    private readonly cache: CachePort,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const dateStr = moment(query.date).format('YYYY-MM-DD');

    const clubs = await this.resolve<Club[]>(
      `clubs:${query.placeId}`,
      86400,
      () => this.alquilaTuCanchaClient.getClubs(query.placeId),
    );

    for (const club of clubs) {
      this.cache
        .set(`club:${club.id}:placeId`, query.placeId, 604800)
        .catch(() => {});
    }

    const clubsWithAvailability = await Promise.all(
      clubs.map(async (club) => {
        const courts = await this.resolve<Court[]>(
          `courts:${club.id}`,
          86400,
          () => this.alquilaTuCanchaClient.getCourts(club.id),
        );

        const courtsWithSlots = await Promise.all(
          courts.map(async (court) => {
            const slots = await this.resolve<Slot[]>(
              `slots:${club.id}:${court.id}:${dateStr}`,
              60,
              () =>
                this.alquilaTuCanchaClient.getAvailableSlots(
                  club.id,
                  court.id,
                  query.date,
                ),
            );
            return { ...court, available: slots };
          }),
        );

        return { ...club, courts: courtsWithSlots };
      }),
    );

    return clubsWithAvailability;
  }

  private async resolve<T>(
    key: string,
    freshForSeconds: number,
    fetch: () => Promise<T>,
  ): Promise<T> {
    const cached = await this.cache.get<T>(key);

    if (cached?.fresh) {
      return cached.value;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending as Promise<T>;
    }

    const promise = this.fetchAndCache(key, freshForSeconds, fetch, cached);
    this.inFlight.set(key, promise);

    try {
      return await promise;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async fetchAndCache<T>(
    key: string,
    freshForSeconds: number,
    fetch: () => Promise<T>,
    cached: CacheEntry<T> | null,
  ): Promise<T> {
    try {
      const value = await fetch();
      await this.cache.set(key, value, freshForSeconds);
      return value;
    } catch (err) {
      if (cached) {
        this.logger.warn(`Fetch failed for ${key}, serving stale data`);
        return cached.value;
      }
      throw err;
    }
  }
}

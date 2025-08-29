import { Inject, Logger } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { RedisService } from '../../redis.service';
import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  private readonly logger = new Logger(GetAvailabilityHandler.name);

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    private readonly redisService: RedisService,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const cacheKey = `availability:${
      query.placeId
    }:${query.date.toISOString()}`;

    this.logger.log(`Checking cache for key: ${cacheKey}`);

    try {
      const cached = await this.redisService.get(cacheKey);

      if (cached) {
        this.logger.log('Cache hit, returning cached data');
        return JSON.parse(cached);
      }
    } catch (err) {
      this.logger.error('Error accessing Redis cache', err);
    }

    this.logger.log('Cache miss, fetching data from API');

    const clubs = await this.alquilaTuCanchaClient.getClubs(query.placeId);

    const result = await Promise.all(
      clubs.map(async (club) => {
        const courts = await this.alquilaTuCanchaClient.getCourts(club.id);
        const courts_with_availability = await Promise.all(
          courts.map(async (court) => {
            const slots = await this.alquilaTuCanchaClient.getAvailableSlots(
              club.id,
              court.id,
              query.date,
            );
            return {
              ...court,
              available: slots,
            };
          }),
        );
        return {
          ...club,
          courts: courts_with_availability,
        };
      }),
    );

    try {
      await this.redisService.set(cacheKey, JSON.stringify(result), 60);
      this.logger.log('Data cached in Redis');
    } catch (err) {
      this.logger.error('Error setting Redis cache', err);
    }
    return result;
  }
}

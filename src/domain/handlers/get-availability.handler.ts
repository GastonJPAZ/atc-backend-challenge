import { Inject } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import { CacheTtl } from '../model/cache-ttl';
import { Club } from '../model/club';
import { Court } from '../model/court';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import { I_CACHE_SERVICE, ICacheService } from '../ports/cache.interface';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(I_CACHE_SERVICE)
    private cacheService: ICacheService,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const dateStr = query.date.toISOString().split('T')[0];

    const fullCacheKey = `availability:${query.placeId}:${dateStr}`;
    const cached = await this.cacheService.get<ClubWithAvailability[]>(
      fullCacheKey,
    );

    if (cached) {
      return cached;
    }

    const clubs = await this.alquilaTuCanchaClient.getClubs(query.placeId);
    const clubs_with_availability = await Promise.all(
      clubs.map((club) => this.buildClubWithAvailability(club, query.date)),
    );

    await this.cacheService.set(
      fullCacheKey,
      clubs_with_availability,
      CacheTtl.FULL_AVAILABILITY,
    );

    return clubs_with_availability;
  }

  private async buildClubWithAvailability(
    club: Club,
    date: Date,
  ): Promise<ClubWithAvailability> {
    const courts = await this.alquilaTuCanchaClient.getCourts(club.id);

    const courts_with_availability = await Promise.all(
      courts.map((court) =>
        this.buildCourtWithAvailability(club.id, court, date),
      ),
    );

    return {
      ...club,
      courts: courts_with_availability,
    };
  }

  private async buildCourtWithAvailability(
    clubId: number,
    court: Court,
    date: Date,
  ): Promise<ClubWithAvailability['courts'][0]> {
    const slots = await this.alquilaTuCanchaClient.getAvailableSlots(
      clubId,
      court.id,
      date,
    );

    return {
      ...court,
      available: slots,
    };
  }
}

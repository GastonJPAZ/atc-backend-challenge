import { Inject } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import * as moment from 'moment';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import { CACHE_CLIENT, CacheClient } from '../ports/cache.client';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(CACHE_CLIENT)
    private cache: CacheClient,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const clubsKey = `clubs:${query.placeId}`;
    let clubs = await this.cache.get(clubsKey);

    if (!clubs) {
      clubs = await this.alquilaTuCanchaClient.getClubs(query.placeId);
      await this.cache.set(clubsKey, clubs);
      for (const club of clubs as any[]) {
        await this.cache.set(`club-place:${club.id}`, query.placeId);
      }
    }

    const clubs_with_availability: ClubWithAvailability[] = [];
    const dateStr = moment(query.date).format('YYYY-MM-DD');

    for (const club of clubs as any[]) {
      const courtsKey = `courts:${club.id}`;
      let courts = await this.cache.get(courtsKey);

      if (!courts) {
        courts = await this.alquilaTuCanchaClient.getCourts(club.id);
        await this.cache.set(courtsKey, courts);
      }

      const courts_with_availability: ClubWithAvailability['courts'] = [];

      for (const court of courts as any[]) {
        const slotKey = `slots:${club.id}:${court.id}:${dateStr}`;
        let slots = await this.cache.get(slotKey);

        if (!slots) {
          slots = await this.alquilaTuCanchaClient.getAvailableSlots(
            club.id,
            court.id,
            query.date,
          );
          await this.cache.set(slotKey, slots);
        }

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
}

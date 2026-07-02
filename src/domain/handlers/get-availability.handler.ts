import { Inject } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availability.query';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    const clubs = await this.alquilaTuCanchaClient.getClubs(query.placeId);
    return Promise.all(
      clubs.map(async (club) => {
        const courts = await this.alquilaTuCanchaClient.getCourts(club.id);
        const courts_with_availability = await Promise.all(
          courts.map(async (court) => {
            const available =
              await this.alquilaTuCanchaClient.getAvailableSlots(
                club.id,
                court.id,
                query.date,
              );
            return { ...court, available };
          }),
        );
        return { ...club, courts: courts_with_availability };
      }),
    );
  }
}

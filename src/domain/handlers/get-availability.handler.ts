import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import { AvailabilityService } from '../services/availability.service';

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  constructor(private readonly availability: AvailabilityService) {}

  execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    return this.availability.getAvailability(query.placeId, query.date);
  }
}

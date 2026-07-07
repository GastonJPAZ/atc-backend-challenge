import { QueryBus } from '@nestjs/cqrs';
import * as moment from 'moment';

import { GetAvailabilityQuery } from '../../domain/commands/get-availaiblity.query';
import { SearchController } from './search.controller';

describe('SearchController', () => {
  it('dispatches GetAvailabilityQuery through the QueryBus', async () => {
    const queryBus = {
      execute: jest.fn().mockResolvedValue([{ id: 1, courts: [] }]),
    } as unknown as QueryBus;
    const controller = new SearchController(queryBus);
    const placeId = 'ChIJW9fXNZNTtpURV6VYAumGQOw';
    const date = moment('2022-12-05').toDate();

    const response = await controller.searchAvailability({ placeId, date });

    expect(queryBus.execute).toHaveBeenCalledWith(
      new GetAvailabilityQuery(placeId, date),
    );
    expect(response).toEqual([{ id: 1, courts: [] }]);
  });
});

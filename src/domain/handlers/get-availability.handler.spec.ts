import * as moment from 'moment';

import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { AvailabilityService } from '../services/availability.service';
import { GetAvailabilityHandler } from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  it('returns the availability from the AvailabilityService read model', async () => {
    const availability = {
      getAvailability: jest
        .fn()
        .mockResolvedValue([{ id: 1, courts: [{ id: 1, available: [] }] }]),
    } as unknown as AvailabilityService;
    const handler = new GetAvailabilityHandler(availability);
    const placeId = '123';
    const date = moment('2022-12-05').toDate();

    const response = await handler.execute(
      new GetAvailabilityQuery(placeId, date),
    );

    expect(availability.getAvailability).toHaveBeenCalledWith(placeId, date);
    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
  });
});

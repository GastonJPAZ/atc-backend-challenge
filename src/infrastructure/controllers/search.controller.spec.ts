import * as moment from 'moment';

import { GetAvailabilitySchema } from './search.controller';

describe('GetAvailabilitySchema', () => {
  it.each([0, 6])(
    'accepts a date with offset %s inside the seven-day window',
    (offset) => {
      const date = moment()
        .startOf('day')
        .add(offset, 'days')
        .format('YYYY-MM-DD');

      expect(
        GetAvailabilitySchema.safeParse({ placeId: 'place', date }).success,
      ).toBe(true);
    },
  );

  it.each([-1, 7])(
    'rejects a date with offset %s outside the seven-day window',
    (offset) => {
      const date = moment()
        .startOf('day')
        .add(offset, 'days')
        .format('YYYY-MM-DD');

      expect(
        GetAvailabilitySchema.safeParse({ placeId: 'place', date }).success,
      ).toBe(false);
    },
  );
});

import * as moment from 'moment';

export const AVAILABILITY_DAYS = 7;

export function nextDays(days = AVAILABILITY_DAYS): string[] {
  return Array.from({ length: days }, (_, i) =>
    moment().add(i, 'days').format('YYYY-MM-DD'),
  );
}

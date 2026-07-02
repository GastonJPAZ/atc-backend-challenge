import * as moment from 'moment';

export const clubsKey = (placeId: string): string => `clubs:${placeId}`;

export const courtsKey = (clubId: number): string => `courts:${clubId}`;

export const slotsKey = (
  clubId: number,
  courtId: number,
  date: Date,
): string => `slots:${clubId}:${courtId}:${moment(date).format('YYYY-MM-DD')}`;

export const slotsClubPrefix = (clubId: number): string => `slots:${clubId}:`;

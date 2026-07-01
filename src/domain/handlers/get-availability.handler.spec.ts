import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { GetAvailabilityQuery } from '../commands/get-availability.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { GetAvailabilityHandler } from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    handler = new GetAvailabilityHandler(client);
  });

  it('returns the availability', async () => {
    client.clubs = {
      '123': [{ id: 1 }],
    };
    client.courts = {
      '1': [{ id: 1 }],
    };
    client.slots = {
      '1_1_2022-12-05': [],
    };
    const placeId = '123';
    const date = moment('2022-12-05').toDate();

    const response = await handler.execute(
      new GetAvailabilityQuery(placeId, date),
    );

    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
  });

  describe('characterization (golden master)', () => {
    const placeId = 'ChIJ-golden-master';
    const date = moment('2022-08-25').toDate();

    const slot = (start: string): Slot => ({
      price: 1000,
      duration: 60,
      datetime: `2022-08-25 ${start}:00`,
      start,
      end: '23:00',
      _priority: 1,
    });

    it('composes clubs -> courts -> slots preserving upstream order and static fields', async () => {
      client.clubs = {
        [placeId]: [
          { id: 1, name: 'Loyal', openhours: [{ day_of_week: 1, open: true }] },
          { id: 2, name: 'Balon', openhours: [{ day_of_week: 1, open: true }] },
        ],
      };
      client.courts = {
        '1': [
          { id: 11, name: 'Cancha 1', attributes: { floor: 'cesped' } },
          { id: 12, name: 'Cancha 2', attributes: { floor: 'cemento' } },
        ],
        '2': [{ id: 21, name: 'Cancha 3', attributes: { floor: 'cesped' } }],
      };
      client.slots = {
        '1_11_2022-08-25': [slot('10:00'), slot('11:00')],
        '1_12_2022-08-25': [slot('18:00')],
        '2_21_2022-08-25': [slot('09:00')],
      };

      const response = await handler.execute(
        new GetAvailabilityQuery(placeId, date),
      );

      expect(response).toEqual([
        {
          id: 1,
          name: 'Loyal',
          openhours: [{ day_of_week: 1, open: true }],
          courts: [
            {
              id: 11,
              name: 'Cancha 1',
              attributes: { floor: 'cesped' },
              available: [slot('10:00'), slot('11:00')],
            },
            {
              id: 12,
              name: 'Cancha 2',
              attributes: { floor: 'cemento' },
              available: [slot('18:00')],
            },
          ],
        },
        {
          id: 2,
          name: 'Balon',
          openhours: [{ day_of_week: 1, open: true }],
          courts: [
            {
              id: 21,
              name: 'Cancha 3',
              attributes: { floor: 'cesped' },
              available: [slot('09:00')],
            },
          ],
        },
      ]);
    });

    it('returns an empty array when there are no clubs for the placeId', async () => {
      client.clubs = { [placeId]: [] };

      const response = await handler.execute(
        new GetAvailabilityQuery(placeId, date),
      );

      expect(response).toEqual([]);
    });
  });
});

class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  clubs: Record<string, (Club & Record<string, unknown>)[]> = {};
  courts: Record<string, (Court & Record<string, unknown>)[]> = {};
  slots: Record<string, Slot[]> = {};
  async getClubs(placeId: string): Promise<Club[]> {
    return this.clubs[placeId];
  }
  async getCourts(clubId: number): Promise<Court[]> {
    return this.courts[String(clubId)];
  }
  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.slots[
      `${clubId}_${courtId}_${moment(date).format('YYYY-MM-DD')}`
    ];
  }
}

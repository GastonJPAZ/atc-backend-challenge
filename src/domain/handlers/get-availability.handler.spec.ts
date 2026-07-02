import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { GetAvailabilityQuery } from '../commands/get-availability.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { GetAvailabilityHandler } from './get-availability.handler';

const buildClub = (overrides: Partial<Club> = {}): Club => ({
  id: 1,
  permalink: 'club',
  name: 'Club',
  logo: 'logo.png',
  logo_url: 'http://logo',
  background: 'bg.jpg',
  background_url: 'http://bg',
  location: { name: 'loc', city: 'City', lat: '0', lng: '0' },
  zone: {
    id: 1,
    name: 'Zone',
    full_name: 'Zone, Prov, Country',
    placeid: 'placeid',
    country: { id: 1, name: 'Argentina', iso_code: 'ar' },
  },
  props: { sponsor: false, favorite: false, stars: '5.00', payment: false },
  attributes: [],
  openhours: [{ day_of_week: 6, open_time: 9, close_time: 24, open: true }],
  ...overrides,
});

const buildCourt = (overrides: Partial<Court> = {}): Court => ({
  id: 1,
  name: 'Court',
  attributes: { floor: 'synthetic', light: true, roofed: true, beelup: false },
  sports: [],
  ...overrides,
});

const buildSlot = (start: string): Slot => ({
  price: 1000,
  duration: 60,
  datetime: `2022-08-25 ${start}`,
  start,
  end: '23:00',
  _priority: 0,
});

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    handler = new GetAvailabilityHandler(client);
  });

  it('returns the availability', async () => {
    client.clubs = {
      '123': [buildClub({ id: 1 })],
    };
    client.courts = {
      '1': [buildCourt({ id: 1 })],
    };
    client.slots = {
      '1_1_2022-12-05': [],
    };
    const placeId = '123';
    const date = moment('2022-12-05').toDate();

    const response = await handler.execute(
      new GetAvailabilityQuery(placeId, date),
    );

    expect(response).toEqual([
      { ...buildClub({ id: 1 }), courts: [{ ...buildCourt({ id: 1 }), available: [] }] },
    ]);
  });

  describe('characterization (golden master)', () => {
    const placeId = 'ChIJ-golden-master';
    const date = moment('2022-08-25').toDate();

    it('composes clubs -> courts -> slots preserving upstream order and static fields', async () => {
      client.clubs = {
        [placeId]: [buildClub({ id: 1, name: 'Loyal' }), buildClub({ id: 2, name: 'Balon' })],
      };
      client.courts = {
        '1': [buildCourt({ id: 11, name: 'Cancha 1' }), buildCourt({ id: 12, name: 'Cancha 2' })],
        '2': [buildCourt({ id: 21, name: 'Cancha 3' })],
      };
      client.slots = {
        '1_11_2022-08-25': [buildSlot('10:00'), buildSlot('11:00')],
        '1_12_2022-08-25': [buildSlot('18:00')],
        '2_21_2022-08-25': [buildSlot('09:00')],
      };

      const response = await handler.execute(
        new GetAvailabilityQuery(placeId, date),
      );

      expect(response).toEqual([
        {
          ...buildClub({ id: 1, name: 'Loyal' }),
          courts: [
            { ...buildCourt({ id: 11, name: 'Cancha 1' }), available: [buildSlot('10:00'), buildSlot('11:00')] },
            { ...buildCourt({ id: 12, name: 'Cancha 2' }), available: [buildSlot('18:00')] },
          ],
        },
        {
          ...buildClub({ id: 2, name: 'Balon' }),
          courts: [
            { ...buildCourt({ id: 21, name: 'Cancha 3' }), available: [buildSlot('09:00')] },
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
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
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

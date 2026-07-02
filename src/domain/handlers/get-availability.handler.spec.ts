import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { GetAvailabilityQuery } from '../commands/get-availability.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { GetAvailabilityHandler } from './get-availability.handler';

import { buildClub, buildCourt, buildSlot } from '../../../test/builders';

const flushMicrotasks = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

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

  describe('parallelism', () => {
    const query = new GetAvailabilityQuery(
      'place',
      moment('2022-08-25').toDate(),
    );

    const buildInner = (): jest.Mocked<AlquilaTuCanchaClient> => ({
      getClubs: jest.fn(),
      getCourts: jest.fn(),
      getAvailableSlots: jest.fn(),
    });

    it('fetches courts for all clubs concurrently', async () => {
      const resolvers: Array<(courts: Court[]) => void> = [];
      const inner = buildInner();
      inner.getClubs.mockResolvedValue([
        buildClub({ id: 1 }),
        buildClub({ id: 2 }),
      ]);
      inner.getCourts.mockImplementation(
        () => new Promise<Court[]>((resolve) => resolvers.push(resolve)),
      );
      inner.getAvailableSlots.mockResolvedValue([]);
      const parallelHandler = new GetAvailabilityHandler(inner);

      const pending = parallelHandler.execute(query);
      await flushMicrotasks();

      expect(inner.getCourts).toHaveBeenCalledTimes(2);

      resolvers.forEach((resolve) => resolve([]));
      await pending;
    });

    it('fetches slots for all courts of a club concurrently', async () => {
      const resolvers: Array<(slots: Slot[]) => void> = [];
      const inner = buildInner();
      inner.getClubs.mockResolvedValue([buildClub({ id: 1 })]);
      inner.getCourts.mockResolvedValue([
        buildCourt({ id: 11 }),
        buildCourt({ id: 12 }),
      ]);
      inner.getAvailableSlots.mockImplementation(
        () => new Promise<Slot[]>((resolve) => resolvers.push(resolve)),
      );
      const parallelHandler = new GetAvailabilityHandler(inner);

      const pending = parallelHandler.execute(query);
      await flushMicrotasks();

      expect(inner.getAvailableSlots).toHaveBeenCalledTimes(2);

      resolvers.forEach((resolve) => resolve([]));
      await pending;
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

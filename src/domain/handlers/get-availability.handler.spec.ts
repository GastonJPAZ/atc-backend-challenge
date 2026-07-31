import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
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
      '123': [{ id: 1 } as Club],
    };
    client.courts = {
      '1': [{ id: 1 } as Court],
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

  it('loads independent clubs and courts concurrently', async () => {
    client.clubs = {
      zone: [{ id: 1 } as Club, { id: 2 } as Club],
    };
    client.courts = {
      '1': [{ id: 10 } as Court],
      '2': [{ id: 20 } as Court],
    };
    client.slots = {
      '1_10_2022-12-05': [],
      '2_20_2022-12-05': [],
    };

    await handler.execute(
      new GetAvailabilityQuery('zone', moment('2022-12-05').toDate()),
    );

    expect(client.maximumConcurrentCourtRequests).toBe(2);
  });
});

class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  slots: Record<string, Slot[]> = {};
  activeCourtRequests = 0;
  maximumConcurrentCourtRequests = 0;
  async getClubs(placeId: string): Promise<Club[]> {
    return this.clubs[placeId];
  }
  async getCourts(clubId: number): Promise<Court[]> {
    this.activeCourtRequests++;
    this.maximumConcurrentCourtRequests = Math.max(
      this.maximumConcurrentCourtRequests,
      this.activeCourtRequests,
    );
    await Promise.resolve();
    this.activeCourtRequests--;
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

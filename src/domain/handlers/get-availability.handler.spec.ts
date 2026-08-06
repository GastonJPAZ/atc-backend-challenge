import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { GetAvailabilityHandler } from './get-availability.handler';
import { InMemoryCacheAdapter } from '../../infrastructure/cache/in-memory-cache.adapter';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;
  let cache: InMemoryCacheAdapter;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    cache = new InMemoryCacheAdapter();
    handler = new GetAvailabilityHandler(client, cache);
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

  it('does not hit the client again on a second identical query (cache hit)', async () => {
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

    const getClubsSpy = jest.spyOn(client, 'getClubs');
    const getCourtsSpy = jest.spyOn(client, 'getCourts');
    const getSlotsSpy = jest.spyOn(client, 'getAvailableSlots');

    await handler.execute(new GetAvailabilityQuery(placeId, date));
    expect(getClubsSpy).toHaveBeenCalledTimes(1);
    expect(getCourtsSpy).toHaveBeenCalledTimes(1);
    expect(getSlotsSpy).toHaveBeenCalledTimes(1);

    const response = await handler.execute(
      new GetAvailabilityQuery(placeId, date),
    );

    expect(getClubsSpy).toHaveBeenCalledTimes(1);
    expect(getCourtsSpy).toHaveBeenCalledTimes(1);
    expect(getSlotsSpy).toHaveBeenCalledTimes(1);
    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
  });

  it('deduplicates concurrent identical queries (avoids cache stampede)', async () => {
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

    const getClubsSpy = jest.spyOn(client, 'getClubs');
    const getCourtsSpy = jest.spyOn(client, 'getCourts');
    const getSlotsSpy = jest.spyOn(client, 'getAvailableSlots');

    // Disparamos 2 queries idénticas "al mismo tiempo" (sin esperar a que la primera termine antes de arrancar la segunda).
    const [responseA, responseB] = await Promise.all([
      handler.execute(new GetAvailabilityQuery(placeId, date)),
      handler.execute(new GetAvailabilityQuery(placeId, date)),
    ]);

    // A pesar de haber sido 2 requests concurrentes, el cliente solo debe haber sido invocado una vez por cada nivel.
    expect(getClubsSpy).toHaveBeenCalledTimes(1);
    expect(getCourtsSpy).toHaveBeenCalledTimes(1);
    expect(getSlotsSpy).toHaveBeenCalledTimes(1);
    expect(responseA).toEqual(responseB);
  });

  it('does NOT deduplicate concurrent queries for different clubs', async () => {
    client.clubs = {
      '123': [{ id: 1 }],
      '456': [{ id: 2 }],
    };
    client.courts = {
      '1': [{ id: 1 }],
      '2': [{ id: 2 }],
    };
    client.slots = {
      '1_1_2022-12-05': [],
      '2_2_2022-12-05': [],
    };
    const date = moment('2022-12-05').toDate();

    const getClubsSpy = jest.spyOn(client, 'getClubs');

    await Promise.all([
      handler.execute(new GetAvailabilityQuery('123', date)),
      handler.execute(new GetAvailabilityQuery('456', date)),
    ]);

    // Son placeIds distintos: cada uno debe haber generado su propia llamada, no deben haberse "pisado" entre sí.
    expect(getClubsSpy).toHaveBeenCalledTimes(2);
    expect(getClubsSpy).toHaveBeenCalledWith('123');
    expect(getClubsSpy).toHaveBeenCalledWith('456');
  });

  it('deduplicates many (15) concurrent identical queries into a single call', async () => {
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

    const getClubsSpy = jest.spyOn(client, 'getClubs');
    const getCourtsSpy = jest.spyOn(client, 'getCourts');
    const getSlotsSpy = jest.spyOn(client, 'getAvailableSlots');

    // Simulamos 15 usuarios buscando exactamente lo mismo "al mismo tiempo" (todas disparadas antes de que la primera termine).
    const requests = Array.from({ length: 15 }, () =>
      handler.execute(new GetAvailabilityQuery(placeId, date)),
    );
    const responses = await Promise.all(requests);

    // Sin importar cuántas requests concurrentes hayan llegado, solo debe haberse hecho 1 llamada real por cada nivel a la mock.
    expect(getClubsSpy).toHaveBeenCalledTimes(1);
    expect(getCourtsSpy).toHaveBeenCalledTimes(1);
    expect(getSlotsSpy).toHaveBeenCalledTimes(1);

    // Las 15 deben haber recibido la misma respuesta.
    const expected = [{ id: 1, courts: [{ id: 1, available: [] }] }];
    for (const response of responses) {
      expect(response).toEqual(expected);
    }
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
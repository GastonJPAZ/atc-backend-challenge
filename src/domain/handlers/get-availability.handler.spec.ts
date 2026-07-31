import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { Zone } from '../model/zone';
import { FreshnessReporter } from '../ports/freshness-reporter';
import { GetAvailabilityHandler } from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;
  let freshness: RecordingFreshnessReporter;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    freshness = new RecordingFreshnessReporter();
    handler = new GetAvailabilityHandler(client, freshness);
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

  it('falla si no se puede resolver ni el listado de clubes', async () => {
    client.failOn = 'clubs';

    await expect(
      handler.execute(new GetAvailabilityQuery('123', new Date())),
    ).rejects.toThrow();
  });

  it('devuelve los clubes que sí respondieron y omite el que falló', async () => {
    client.clubs = { '123': [{ id: 1 }, { id: 2 }] };
    client.courts = { '1': [{ id: 1 }] };
    client.slots = { '1_1_2022-12-05': [] };
    // El club 2 no tiene canchas cargadas: el fake tira error.

    const response = await handler.execute(
      new GetAvailabilityQuery('123', moment('2022-12-05').toDate()),
    );

    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
    expect(freshness.partial).toBe(1);
  });

  it('omite la cancha cuya disponibilidad no se pudo resolver', async () => {
    client.clubs = { '123': [{ id: 1 }] };
    client.courts = { '1': [{ id: 1 }, { id: 2 }] };
    client.slots = { '1_1_2022-12-05': [] };
    // La cancha 2 no tiene slots cargados: el fake tira error.

    const response = await handler.execute(
      new GetAvailabilityQuery('123', moment('2022-12-05').toDate()),
    );

    expect(response).toEqual([{ id: 1, courts: [{ id: 1, available: [] }] }]);
    expect(freshness.partial).toBe(1);
  });

  it('no marca nada cuando la respuesta salió completa', async () => {
    client.clubs = { '123': [{ id: 1 }] };
    client.courts = { '1': [{ id: 1 }] };
    client.slots = { '1_1_2022-12-05': [] };

    await handler.execute(
      new GetAvailabilityQuery('123', moment('2022-12-05').toDate()),
    );

    expect(freshness.partial).toBe(0);
  });
});

class RecordingFreshnessReporter implements FreshnessReporter {
  stale = 0;
  partial = 0;
  reportStale(): void {
    this.stale++;
  }
  reportPartial(): void {
    this.partial++;
  }
}

class FakeAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  slots: Record<string, Slot[]> = {};
  zones: Zone[] = [];
  /** Simula que el origen no responde para ese tipo de dato. */
  failOn?: 'clubs';

  async getZones(): Promise<Zone[]> {
    return this.zones;
  }
  async getClubs(placeId: string): Promise<Club[]> {
    if (this.failOn === 'clubs') {
      throw new Error('la mock no responde');
    }
    return this.clubs[placeId];
  }
  async getCourts(clubId: number): Promise<Court[]> {
    return this.orFail(this.courts[String(clubId)], `courts ${clubId}`);
  }
  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const key = `${clubId}_${courtId}_${moment(date).format('YYYY-MM-DD')}`;
    return this.orFail(this.slots[key], `slots ${key}`);
  }

  private orFail<T>(value: T | undefined, what: string): T {
    if (value === undefined) {
      throw new Error(`la mock no responde: ${what}`);
    }
    return value;
  }
}

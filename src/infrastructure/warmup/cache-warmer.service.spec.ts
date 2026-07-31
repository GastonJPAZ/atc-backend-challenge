import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { Zone } from '../../domain/model/zone';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { RequestContext } from '../context/request-context';
import { CacheWarmerService } from './cache-warmer.service';

describe('CacheWarmerService', () => {
  let client: RecordingClient;

  const build = (overrides: Record<string, unknown> = {}) =>
    new CacheWarmerService(
      client,
      new RequestContext(),
      new ConfigService({ WARMUP_DAYS: 3, WARMUP_PACE_MS: 0, ...overrides }),
    );

  beforeEach(() => {
    client = new RecordingClient();
  });

  it('recorre todas las combinaciones de cancha y fecha', async () => {
    client.zones = [zone('place-1')];
    client.clubs = { 'place-1': [{ id: 1 }, { id: 2 }] };
    client.courts = { '1': [{ id: 10 }], '2': [{ id: 20 }, { id: 21 }] };

    await build().warm();

    // 3 canchas × 3 días
    expect(client.slotCalls).toHaveLength(9);
  });

  it('cubre exactamente los próximos N días desde hoy', async () => {
    client.zones = [zone('place-1')];
    client.clubs = { 'place-1': [{ id: 1 }] };
    client.courts = { '1': [{ id: 10 }] };

    await build().warm();

    const dates = client.slotCalls.map((c) =>
      moment(c.date).format('YYYY-MM-DD'),
    );
    expect(dates).toEqual([
      moment().format('YYYY-MM-DD'),
      moment().add(1, 'day').format('YYYY-MM-DD'),
      moment().add(2, 'days').format('YYYY-MM-DD'),
    ]);
  });

  it('precalienta todas las zonas, no solo la primera', async () => {
    client.zones = [zone('place-1'), zone('place-2')];
    client.clubs = { 'place-1': [{ id: 1 }], 'place-2': [{ id: 2 }] };
    client.courts = { '1': [{ id: 10 }], '2': [{ id: 20 }] };

    await build().warm();

    expect(client.slotCalls.map((c) => c.clubId)).toEqual(
      expect.arrayContaining([1, 2]),
    );
  });

  it('no explota si el origen falla, para no tumbar la aplicación', async () => {
    client.failZones = true;

    await expect(build().warm()).resolves.toBeUndefined();
  });

  it('espacia las requests que van al origen para no comerse la cuota', async () => {
    client.zones = [zone('place-1')];
    client.clubs = { 'place-1': [{ id: 1 }] };
    client.courts = { '1': [{ id: 10 }] };
    client.slotDelayMs = 10;

    const started = Date.now();
    await build({ WARMUP_PACE_MS: 30 }).warm();

    // 3 fechas: cada una tarda ~10ms y descansa 30ms después.
    expect(Date.now() - started).toBeGreaterThanOrEqual(90);
  });

  it('no corre dos ciclos en paralelo', async () => {
    client.zones = [zone('place-1')];
    client.clubs = { 'place-1': [{ id: 1 }] };
    client.courts = { '1': [{ id: 10 }] };
    const warmer = build();

    await Promise.all([warmer.warm(), warmer.warm()]);

    expect(client.slotCalls).toHaveLength(3);
  });
});

function zone(placeid: string): Zone {
  return { id: 1, name: placeid, placeid };
}

class RecordingClient implements AlquilaTuCanchaClient {
  zones: Zone[] = [];
  clubs: Record<string, Club[]> = {};
  courts: Record<string, Court[]> = {};
  failZones = false;
  slotDelayMs = 0;
  slotCalls: { clubId: number; courtId: number; date: Date }[] = [];

  async getZones(): Promise<Zone[]> {
    if (this.failZones) {
      throw new Error('la mock no responde');
    }
    return this.zones;
  }
  async getClubs(placeId: string): Promise<Club[]> {
    return this.clubs[placeId] ?? [];
  }
  async getCourts(clubId: number): Promise<Court[]> {
    return this.courts[String(clubId)] ?? [];
  }
  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    this.slotCalls.push({ clubId, courtId, date });
    if (this.slotDelayMs > 0) {
      await new Promise((resolve) =>
        setTimeout(() => resolve(null), this.slotDelayMs),
      );
    }
    return [];
  }
}

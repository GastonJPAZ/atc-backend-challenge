import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { FreshnessReporter } from '../../domain/ports/freshness-reporter';
import { CacheRepository } from '../cache/cache.repository';
import { cacheKeys } from '../cache/cache-keys';
import { CachedAlquilaTuCanchaClient } from './cached-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

describe('CachedAlquilaTuCanchaClient', () => {
  let cache: InMemoryCacheRepository;
  let origin: FakeHTTPClient;
  let client: CachedAlquilaTuCanchaClient;
  let freshness: RecordingFreshnessReporter;

  const date = moment('2022-12-05').toDate();

  beforeEach(() => {
    cache = new InMemoryCacheRepository();
    origin = new FakeHTTPClient();
    freshness = new RecordingFreshnessReporter();
    client = new CachedAlquilaTuCanchaClient(
      origin as unknown as HTTPAlquilaTuCanchaClient,
      cache,
      freshness,
    );
  });

  it('consulta el origen la primera vez y cachea el resultado', async () => {
    origin.clubs = [{ id: 1 }];

    await expect(client.getClubs('123')).resolves.toEqual([{ id: 1 }]);
    await expect(client.getClubs('123')).resolves.toEqual([{ id: 1 }]);

    expect(origin.calls.getClubs).toBe(1);
  });

  it('cachea las canchas y la disponibilidad por separado', async () => {
    origin.courts = [{ id: 10 }];
    origin.slots = [slot('09:00')];

    await client.getCourts(1);
    await client.getCourts(1);
    await client.getAvailableSlots(1, 10, date);
    await client.getAvailableSlots(1, 10, date);

    expect(origin.calls.getCourts).toBe(1);
    expect(origin.calls.getAvailableSlots).toBe(1);
    expect(await cache.get(cacheKeys.slots(1, 10, date))).toEqual([
      slot('09:00'),
    ]);
  });

  it('no cachea entre fechas distintas', async () => {
    origin.slots = [slot('09:00')];

    await client.getAvailableSlots(1, 10, date);
    await client.getAvailableSlots(1, 10, moment('2022-12-06').toDate());

    expect(origin.calls.getAvailableSlots).toBe(2);
  });

  it('agrupa pedidos concurrentes de la misma clave en una sola request', async () => {
    origin.clubs = [{ id: 1 }];
    origin.delayed = true;

    const results = await Promise.all([
      client.getClubs('123'),
      client.getClubs('123'),
      client.getClubs('123'),
    ]);

    expect(origin.calls.getClubs).toBe(1);
    expect(results).toEqual([[{ id: 1 }], [{ id: 1 }], [{ id: 1 }]]);
  });

  it('devuelve datos desactualizados si el origen falla', async () => {
    origin.clubs = [{ id: 1 }];
    await client.getClubs('123');

    // Se vence el cache "fresco" pero sobrevive la copia stale.
    await cache.del(cacheKeys.clubs('123'));
    origin.fail = true;

    await expect(client.getClubs('123')).resolves.toEqual([{ id: 1 }]);
    expect(freshness.stale).toBe(1);
  });

  it('no marca la respuesta como vieja cuando el origen responde bien', async () => {
    origin.clubs = [{ id: 1 }];

    await client.getClubs('123');

    expect(freshness.stale).toBe(0);
  });

  it('propaga el error si el origen falla y no hay nada cacheado', async () => {
    origin.fail = true;

    await expect(client.getClubs('123')).rejects.toThrow('origen caído');
  });
});

function slot(start: string): Slot {
  return {
    price: 4000,
    duration: 60,
    datetime: `2022-12-05 ${start}`,
    start,
    end: '10:00',
    _priority: 0,
  };
}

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

class FakeHTTPClient {
  clubs: Club[] = [];
  courts: Court[] = [];
  slots: Slot[] = [];
  fail = false;
  delayed = false;
  calls = { getClubs: 0, getCourts: 0, getAvailableSlots: 0 };

  async getClubs(): Promise<Club[]> {
    this.calls.getClubs++;
    return this.respond(this.clubs);
  }
  async getCourts(): Promise<Court[]> {
    this.calls.getCourts++;
    return this.respond(this.courts);
  }
  async getAvailableSlots(): Promise<Slot[]> {
    this.calls.getAvailableSlots++;
    return this.respond(this.slots);
  }

  private async respond<T>(value: T): Promise<T> {
    if (this.delayed) {
      await new Promise((resolve) => setImmediate(() => resolve(null)));
    }
    if (this.fail) {
      throw new Error('origen caído');
    }
    return value;
  }
}

class InMemoryCacheRepository implements CacheRepository {
  private store = new Map<string, string>();

  async get<T>(key: string): Promise<T | undefined> {
    const raw = this.store.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, JSON.stringify(value));
  }
  async del(key: string): Promise<void> {
    this.store.delete(key);
  }
  async delByPattern(pattern: string): Promise<void> {
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    for (const key of this.store.keys()) {
      if (regex.test(key)) {
        this.store.delete(key);
      }
    }
  }
}

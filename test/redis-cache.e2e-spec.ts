import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

import { Club } from '../src/domain/model/club';
import { Court } from '../src/domain/model/court';
import { Slot } from '../src/domain/model/slot';
import { AlquilaTuCanchaClient } from '../src/domain/ports/aquila-tu-cancha.client';
import {
  cacheKeys,
  cacheTtlSeconds,
} from '../src/infrastructure/cache/cache-keys';
import { RedisCacheStore } from '../src/infrastructure/cache/redis-cache.store';
import { CachingAlquilaTuCanchaClient } from '../src/infrastructure/clients/caching-alquila-tu-cancha.client';

jest.setTimeout(30_000);

// Agregado por Iván Bazán: integración del caché contra REDIS REAL.
//
// Los unit tests del decorator corren contra un store en memoria y verifican COMPORTAMIENTO
// (read-through, single-flight, TTL). Este spec verifica lo que ese doble no puede: que el
// ADAPTADOR hable bien con Redis — serialización de ida y vuelta, TTL efectivamente aplicado sobre
// la clave, y semántica de SET para el índice de fechas.
//
// No usa el mock: el upstream es un doble que cuenta llamadas. Cuesta CERO requests del
// presupuesto de 60/min, así que se puede correr junto a los gates de correctitud sin competirles.
// Las claves usan ids propios (999xxx) para no pisar lo que cachean las otras suites.

const PLACE_ID = 'redis-cache-e2e-spec';
const CLUB_ID = 999001;
const COURT_ID = 999002;
const DATE = new Date('2022-08-19T12:00:00Z');

describe('Caché sobre Redis real (integración)', () => {
  let redis: Redis;
  let store: RedisCacheStore;
  let upstream: CountingUpstream;
  let client: CachingAlquilaTuCanchaClient;

  beforeAll(async () => {
    redis = new Redis(
      process.env.REDIS_URL ?? 'redis://localhost:6379',
    ) as Redis;

    store = new RedisCacheStore({
      get: <T>(key: string, fallback: T) =>
        (process.env.REDIS_URL ?? fallback) as T,
    } as unknown as ConfigService);

    // Agregado por Iván Bazán: es lo que hace Nest por nosotros en la app real. Sin esperar a que
    // la conexión esté lista, `enableOfflineQueue: false` rechaza cada comando al instante, el
    // decorator lo trata como miss y el spec mediría un caché que nunca llegó a escribir nada.
    await store.onModuleInit();
  });

  beforeEach(async () => {
    // Se limpian sólo las claves de este spec, no todo Redis: un FLUSHALL borraría el caché que
    // las otras suites ya construyeron y las obligaría a re-pegarle al mock, gastando presupuesto.
    await redis.del(
      cacheKeys.clubs(PLACE_ID),
      cacheKeys.courts(CLUB_ID),
      cacheKeys.slots(CLUB_ID, COURT_ID, DATE),
      cacheKeys.clubPlace(CLUB_ID),
      cacheKeys.courtIds(CLUB_ID),
      cacheKeys.slotDates(CLUB_ID, COURT_ID),
    );

    upstream = new CountingUpstream();
    client = new CachingAlquilaTuCanchaClient(upstream, store);
  });

  afterAll(async () => {
    await store.onModuleDestroy();
    await redis.quit();
  });

  it('en miss guarda en Redis y en hit no vuelve a pegar al upstream', async () => {
    upstream.courts = [{ id: COURT_ID, name: 'Cancha 1' } as Court];

    const first = await client.getCourts(CLUB_ID);
    const second = await client.getCourts(CLUB_ID);

    expect(first).toEqual(second);
    expect(upstream.calls.courts).toBe(1);

    const raw = await redis.get(cacheKeys.courts(CLUB_ID));
    // Desde la Fase 4 lo almacenado es un sobre `{ v, f }`: el valor más hasta cuándo es fresco.
    // El TTL de Redis pasó a ser la retención (para poder servir stale), y la frescura viaja
    // adentro del valor.
    expect(JSON.parse(raw as string)).toEqual({
      v: [{ id: COURT_ID, name: 'Cancha 1' }],
      f: expect.any(Number),
    });
  });

  it('sobrevive el round-trip de serialización sin deformar el dato', async () => {
    const slots: Slot[] = [
      {
        price: 4000,
        duration: 60,
        datetime: '2022-08-19 10:00',
        start: '10:00',
        end: '11:00',
        _priority: 0,
      },
    ];
    upstream.slots = slots;

    await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);
    const fromCache = await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

    expect(fromCache).toEqual(slots);
  });

  // Agregado por Iván Bazán: la regla "toda clave lleva TTL, sin excepción" sólo se puede
  // verificar de verdad contra Redis — el TTL es estado del servidor, no del código. Una clave sin
  // vencimiento sobrevive para siempre a un evento perdido, que es el modo de fallo que la
  // política de TTL existe para acotar.
  it('TODA clave escrita queda con TTL, incluidos los índices', async () => {
    upstream.clubs = [{ id: CLUB_ID, name: 'Club' } as Club];
    upstream.courts = [{ id: COURT_ID, name: 'Cancha' } as Court];

    await client.getClubs(PLACE_ID);
    await client.getCourts(CLUB_ID);
    await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

    const claves = [
      cacheKeys.clubs(PLACE_ID),
      cacheKeys.courts(CLUB_ID),
      cacheKeys.slots(CLUB_ID, COURT_ID, DATE),
      cacheKeys.clubPlace(CLUB_ID),
      cacheKeys.courtIds(CLUB_ID),
      cacheKeys.slotDates(CLUB_ID, COURT_ID),
    ];

    for (const clave of claves) {
      // -1 = existe sin TTL, -2 = no existe. Ambos son fallas distintas y ambas importan.
      const ttl = await redis.ttl(clave);
      expect({ clave, ttl }).toEqual({
        clave,
        ttl: expect.any(Number),
      });
      expect(ttl).toBeGreaterThan(0);
    }
  });

  it('los índices vencen después que los datos que indexan', async () => {
    upstream.slots = [];

    await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

    const ttlSlots = await redis.ttl(cacheKeys.slots(CLUB_ID, COURT_ID, DATE));
    const ttlIndice = await redis.ttl(cacheKeys.slotDates(CLUB_ID, COURT_ID));

    expect(ttlIndice).toBeGreaterThan(ttlSlots);
    // El TTL en Redis es la retención, no la frescura: el valor se conserva vencido para poder
    // servirlo como stale si el upstream se cae.
    expect(ttlSlots).toBeLessThanOrEqual(cacheTtlSeconds.retention);
    expect(ttlSlots).toBeGreaterThan(cacheTtlSeconds.slots);
  });

  it('idx:slot-dates acumula fechas como SET real de Redis', async () => {
    await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);
    await client.getAvailableSlots(
      CLUB_ID,
      COURT_ID,
      new Date('2022-08-21T12:00:00Z'),
    );
    // Repetir una fecha ya presente no la duplica: es un SET, no una lista.
    await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

    const fechas = await redis.smembers(cacheKeys.slotDates(CLUB_ID, COURT_ID));

    expect(fechas.sort()).toEqual(['2022-08-19', '2022-08-21']);
  });

  it('cachea el vacío: un club sin canchas no se re-consulta', async () => {
    upstream.courts = [];

    await client.getCourts(CLUB_ID);
    await client.getCourts(CLUB_ID);

    expect(upstream.calls.courts).toBe(1);
    // El vacío se guarda dentro del sobre, igual que cualquier otro valor.
    expect(
      JSON.parse((await redis.get(cacheKeys.courts(CLUB_ID))) as string),
    ).toEqual({ v: [], f: expect.any(Number) });
  });

  it('single-flight deduplica contra Redis real', async () => {
    upstream.paused = true;

    const concurrentes = Array.from({ length: 5 }, () =>
      client.getCourts(CLUB_ID),
    );

    // Agregado por Iván Bazán: contra Redis real la lectura de caché es un round-trip de red, así
    // que no alcanza con ceder un tick como en el unit test con store en memoria — hay que esperar
    // a que alguna de las cinco llegue efectivamente al upstream. Se espera por la CONDICIÓN, no
    // por un tiempo fijo: sigue siendo determinista y no introduce un sleep arbitrario.
    await waitUntil(() => upstream.calls.courts > 0);

    // Se despausa además de liberar: si el single-flight estuviera roto, las otras cuatro llegarían
    // al upstream DESPUÉS del release y quedarían colgadas para siempre. Así el test falla con una
    // aserción clara (calls > 1) en vez de morir por timeout, que no dice nada.
    upstream.paused = false;
    upstream.releaseAll();
    await Promise.all(concurrentes);

    expect(upstream.calls.courts).toBe(1);
  });
});

// Agregado por Iván Bazán: espera a que se cumpla una condición cediendo el control, con tope.
// No es un `sleep`: no fija una duración, espera un hecho observable y falla con un mensaje útil
// si no ocurre.
async function waitUntil(
  condition: () => boolean,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(
        `La condición no se cumplió en ${timeoutMs}ms (¿el upstream nunca fue llamado?)`,
      );
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

class CountingUpstream implements AlquilaTuCanchaClient {
  readonly calls = { clubs: 0, courts: 0, slots: 0 };
  clubs: Club[] = [];
  courts: Court[] = [];
  slots: Slot[] = [];
  paused = false;

  private waiting: Array<() => void> = [];

  async getClubs(): Promise<Club[]> {
    this.calls.clubs++;
    await this.gate();
    return this.clubs;
  }

  async getCourts(): Promise<Court[]> {
    this.calls.courts++;
    await this.gate();
    return this.courts;
  }

  async getAvailableSlots(): Promise<Slot[]> {
    this.calls.slots++;
    await this.gate();
    return this.slots;
  }

  releaseAll(): void {
    const pending = this.waiting;
    this.waiting = [];
    pending.forEach((resolve) => resolve());
  }

  private async gate(): Promise<void> {
    if (!this.paused) {
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
}

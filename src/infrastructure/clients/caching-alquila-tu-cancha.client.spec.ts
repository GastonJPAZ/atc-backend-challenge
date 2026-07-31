import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CacheStore } from '../../domain/ports/cache.store';
import { cacheKeys, cacheTtlSeconds } from '../cache/cache-keys';
import { InMemoryCacheStore } from '../cache/in-memory-cache.store';
import { CachingAlquilaTuCanchaClient } from './caching-alquila-tu-cancha.client';

// Agregado por Iván Bazán: specs del decorator de caché. Corren contra el store en memoria con
// reloj falso: sin Redis, sin `sleep()`, deterministas. Los tests de integración (contra Redis
// real) verifican el ADAPTADOR; estos verifican el COMPORTAMIENTO de caché, que es lo que puede
// romperse al refactorizar.
//
// Las claves esperadas se construyen SIEMPRE con `cacheKeys`, nunca a mano. Escribirlas a mano
// recrearía el segundo constructor de claves que la sección 5.1 del roadmap existe para evitar:
// el test pasaría con el mismo error de tipeo que el código y no detectaría nada.

const PLACE_ID = 'place-1';
const DATE = new Date('2022-08-19T12:00:00Z');
const CLUB_ID = 578;
const COURT_ID = 1786;

const club = (id: number) => ({ id, name: `Club ${id}` } as Club);
const court = (id: number) => ({ id, name: `Cancha ${id}` } as Court);
const slot = (price: number) => ({ price } as Slot);

describe('CachingAlquilaTuCanchaClient', () => {
  let clock: number;
  let store: InMemoryCacheStore;
  let upstream: FakeUpstream;
  let client: CachingAlquilaTuCanchaClient;

  beforeEach(() => {
    clock = Date.UTC(2022, 7, 19);
    store = new InMemoryCacheStore(() => clock);
    upstream = new FakeUpstream();
    // Agregado por Iván Bazán: el MISMO reloj para el store y para el decorator. Desde la Fase 4 la
    // frescura la decide el decorator (viaja dentro del valor) y la retención la decide el store:
    // si cada uno usara su propio reloj, avanzar el tiempo movería sólo la mitad del sistema.
    client = new CachingAlquilaTuCanchaClient(upstream, store, {
      now: () => clock,
      sleep: async () => undefined,
    });
  });

  const advanceSeconds = (seconds: number) => {
    clock += seconds * 1000;
  };

  describe('read-through', () => {
    it('en miss pega al upstream y guarda el resultado', async () => {
      upstream.clubs = [club(1)];

      const result = await client.getClubs(PLACE_ID);

      expect(result).toEqual([club(1)]);
      expect(upstream.calls.clubs).toBe(1);
      // Desde la Fase 4 lo guardado es un sobre `{ v, f }`: el valor más hasta cuándo es fresco.
      await expect(store.get(cacheKeys.clubs(PLACE_ID))).resolves.toEqual({
        v: [club(1)],
        f: clock + cacheTtlSeconds.clubs * 1000,
      });
    });

    it('en hit devuelve lo cacheado sin tocar el upstream', async () => {
      upstream.clubs = [club(1)];
      await client.getClubs(PLACE_ID);

      const result = await client.getClubs(PLACE_ID);

      expect(result).toEqual([club(1)]);
      expect(upstream.calls.clubs).toBe(1);
    });

    it('cachea las tres operaciones de forma independiente', async () => {
      upstream.courts = [court(COURT_ID)];
      upstream.slots = [slot(4000)];

      await client.getCourts(CLUB_ID);
      await client.getCourts(CLUB_ID);
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

      expect(upstream.calls.courts).toBe(1);
      expect(upstream.calls.slots).toBe(1);
    });

    it('distingue fechas distintas de la misma cancha', async () => {
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);
      await client.getAvailableSlots(
        CLUB_ID,
        COURT_ID,
        new Date('2022-08-20T12:00:00Z'),
      );

      expect(upstream.calls.slots).toBe(2);
    });
  });

  describe('cacheo de resultados vacíos', () => {
    // Agregado por Iván Bazán: es el caso que más conviene cachear. Un club sin canchas devuelve
    // 404, que la Fase 1 traduce a `[]` — pero ese 404 igual costó una request del presupuesto de
    // 60/min. Sin cachear el vacío se re-pregunta por todo lo que no existe, para siempre.
    it('un [] cacheado es un hit, no un miss', async () => {
      upstream.courts = [];

      await client.getCourts(CLUB_ID);
      const result = await client.getCourts(CLUB_ID);

      expect(result).toEqual([]);
      expect(upstream.calls.courts).toBe(1);
    });

    it('también cachea slots vacíos', async () => {
      upstream.slots = [];

      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

      expect(upstream.calls.slots).toBe(1);
    });
  });

  describe('single-flight', () => {
    it('N búsquedas concurrentes en frío de la misma clave ⇒ 1 sola llamada upstream', async () => {
      upstream.paused = true;
      upstream.clubs = [club(1)];

      const concurrent = [
        client.getClubs(PLACE_ID),
        client.getClubs(PLACE_ID),
        client.getClubs(PLACE_ID),
        client.getClubs(PLACE_ID),
        client.getClubs(PLACE_ID),
      ];
      await flush();

      expect(upstream.calls.clubs).toBe(1);

      upstream.releaseAll();
      const results = await Promise.all(concurrent);

      // Todas reciben el mismo resultado, no sólo la primera.
      results.forEach((result) => expect(result).toEqual([club(1)]));
      expect(upstream.calls.clubs).toBe(1);
    });

    it('no deduplica claves distintas', async () => {
      upstream.paused = true;

      const concurrent = [
        client.getAvailableSlots(CLUB_ID, COURT_ID, DATE),
        client.getAvailableSlots(CLUB_ID, COURT_ID + 1, DATE),
      ];
      await flush();

      expect(upstream.calls.slots).toBe(2);

      upstream.releaseAll();
      await Promise.all(concurrent);
    });

    it('libera la clave tras un fallo: el siguiente intento vuelve a pegar', async () => {
      upstream.failNext = true;

      await expect(client.getClubs(PLACE_ID)).rejects.toThrow('upstream caído');

      // Si el mapa de in-flight quedara con la promesa rechazada, esta llamada fallaría también
      // y la clave quedaría envenenada para siempre.
      upstream.clubs = [club(1)];
      await expect(client.getClubs(PLACE_ID)).resolves.toEqual([club(1)]);
      expect(upstream.calls.clubs).toBe(2);
    });
  });

  describe('TTL', () => {
    it('vuelve a pegar al upstream cuando vence el TTL de slots', async () => {
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);
      expect(upstream.calls.slots).toBe(1);

      advanceSeconds(cacheTtlSeconds.slots + 1);
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

      expect(upstream.calls.slots).toBe(2);
    });

    it('los estáticos sobreviven al TTL de slots', async () => {
      await client.getCourts(CLUB_ID);

      advanceSeconds(cacheTtlSeconds.slots + 1);
      await client.getCourts(CLUB_ID);

      expect(upstream.calls.courts).toBe(1);
    });
  });

  describe('índices para la invalidación de la Fase 5', () => {
    it('idx:club-place mapea cada club a su placeId', async () => {
      upstream.clubs = [club(1), club(2)];

      await client.getClubs(PLACE_ID);

      await expect(store.get(cacheKeys.clubPlace(1))).resolves.toBe(PLACE_ID);
      await expect(store.get(cacheKeys.clubPlace(2))).resolves.toBe(PLACE_ID);
    });

    it('idx:court-ids enumera las canchas del club', async () => {
      upstream.courts = [court(10), court(11)];

      await client.getCourts(CLUB_ID);

      await expect(store.get(cacheKeys.courtIds(CLUB_ID))).resolves.toEqual([
        10, 11,
      ]);
    });

    it('idx:slot-dates acumula todas las fechas cacheadas de la cancha', async () => {
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);
      await client.getAvailableSlots(
        CLUB_ID,
        COURT_ID,
        new Date('2022-08-21T12:00:00Z'),
      );

      const dates = await store.membersOf(
        cacheKeys.slotDates(CLUB_ID, COURT_ID),
      );

      expect(dates.sort()).toEqual(['2022-08-19', '2022-08-21']);
    });

    // Agregado por Iván Bazán: trampa documentada en 5.4 del roadmap. Si el índice de fechas
    // venciera antes que los slots que indexa, la invalidación perdería de vista fechas que
    // todavía están cacheadas — el mismo bug que enumerar 8 días, por otra vía.
    it('el índice de fechas sobrevive a la retención de los slots que indexa', async () => {
      await client.getAvailableSlots(CLUB_ID, COURT_ID, DATE);

      // Se avanza más allá de la RETENCIÓN, no de la frescura: desde la Fase 4 un valor vencido se
      // conserva para servirlo como stale, así que la comparación del invariante de 5.4 pasó a ser
      // contra la retención.
      advanceSeconds(cacheTtlSeconds.retention + 1);

      await expect(
        store.get(cacheKeys.slots(CLUB_ID, COURT_ID, DATE)),
      ).resolves.toBeNull();
      await expect(
        store.membersOf(cacheKeys.slotDates(CLUB_ID, COURT_ID)),
      ).resolves.toEqual(['2022-08-19']);
    });
  });

  // Agregado por Iván Bazán (Fase 4): fallback a stale. Implementa la regla explícita del enunciado
  // "es preferible devolver resultados desactualizados que no devolver nada".
  describe('fallback a stale cuando el upstream falla', () => {
    it('sirve el valor vencido en vez de propagar el error', async () => {
      upstream.courts = [court(10)];
      await client.getCourts(CLUB_ID);

      advanceSeconds(cacheTtlSeconds.courts + 1);
      upstream.failNext = true;

      await expect(client.getCourts(CLUB_ID)).resolves.toEqual([court(10)]);
    });

    it('sin nada guardado no hay stale que servir: el error se propaga', async () => {
      upstream.failNext = true;

      await expect(client.getCourts(CLUB_ID)).rejects.toThrow('upstream caído');
    });

    it('un valor FRESCO ni siquiera intenta el upstream', async () => {
      upstream.courts = [court(10)];
      await client.getCourts(CLUB_ID);

      upstream.failNext = true;

      await expect(client.getCourts(CLUB_ID)).resolves.toEqual([court(10)]);
      // Una sola llamada en total: la del miss inicial.
      expect(upstream.calls.courts).toBe(1);
    });

    // Agregado por Iván Bazán: servir stale no debe extender su vida. Si al servirlo se reescribiera
    // con frescura nueva, un upstream caído dejaría el dato viejo congelado para siempre y la API
    // nunca volvería a intentar traer datos reales.
    it('servir stale no renueva su frescura: se sigue intentando el upstream', async () => {
      upstream.courts = [court(10)];
      await client.getCourts(CLUB_ID);
      advanceSeconds(cacheTtlSeconds.courts + 1);

      upstream.failNext = true;
      await client.getCourts(CLUB_ID);
      upstream.failNext = true;
      await client.getCourts(CLUB_ID);

      // Tres llamadas: el miss inicial y un intento por cada lectura stale.
      expect(upstream.calls.courts).toBe(3);
    });

    it('cuando el upstream vuelve, el valor se refresca', async () => {
      upstream.courts = [court(10)];
      await client.getCourts(CLUB_ID);
      advanceSeconds(cacheTtlSeconds.courts + 1);

      upstream.courts = [court(11)];
      await expect(client.getCourts(CLUB_ID)).resolves.toEqual([court(11)]);
      // Y ahora está fresco otra vez: no vuelve a pegar.
      await client.getCourts(CLUB_ID);
      expect(upstream.calls.courts).toBe(2);
    });

    it('N lecturas stale concurrentes hacen un solo intento al upstream', async () => {
      upstream.courts = [court(10)];
      await client.getCourts(CLUB_ID);
      advanceSeconds(cacheTtlSeconds.courts + 1);

      upstream.paused = true;
      const concurrentes = Array.from({ length: 4 }, () =>
        client.getCourts(CLUB_ID),
      );
      await flush();

      expect(upstream.calls.courts).toBe(2);

      upstream.releaseAll();
      await Promise.all(concurrentes);
    });
  });

  describe('resiliencia del caché', () => {
    // Agregado por Iván Bazán: un caché caído tiene que degradar a "sin caché", nunca a "sin
    // servicio". Es lo contrario del fallback a stale de la Fase 4, y las dos direcciones importan.
    it('si el caché no lee, sigue contra el upstream', async () => {
      client = new CachingAlquilaTuCanchaClient(upstream, brokenStore());
      upstream.clubs = [club(1)];

      await expect(client.getClubs(PLACE_ID)).resolves.toEqual([club(1)]);
    });

    it('si el caché no escribe, la búsqueda igual responde', async () => {
      client = new CachingAlquilaTuCanchaClient(upstream, brokenStore());
      upstream.courts = [court(10)];

      await expect(client.getCourts(CLUB_ID)).resolves.toEqual([court(10)]);
    });
  });
});

const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

// Agregado por Iván Bazán: store que falla en toda operación, para verificar que el decorator
// degrada en vez de propagar el error.
function brokenStore(): CacheStore {
  const fail = () => Promise.reject(new Error('redis caído'));
  return {
    get: fail,
    set: fail,
    del: fail,
    addToSet: fail,
    membersOf: fail,
  } as unknown as CacheStore;
}

// Agregado por Iván Bazán: upstream falso que cuenta llamadas y puede quedar en pausa, para
// observar el single-flight sin depender de tiempos reales.
class FakeUpstream implements AlquilaTuCanchaClient {
  readonly calls = { clubs: 0, courts: 0, slots: 0 };
  clubs: Club[] = [];
  courts: Court[] = [];
  slots: Slot[] = [];
  paused = false;
  failNext = false;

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
    if (this.failNext) {
      this.failNext = false;
      throw new Error('upstream caído');
    }
    if (!this.paused) {
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
}

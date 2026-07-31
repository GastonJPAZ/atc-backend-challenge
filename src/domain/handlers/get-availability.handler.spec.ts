import * as moment from 'moment';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { GetAvailabilityQuery } from '../commands/get-availaiblity.query';
import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import {
  GetAvailabilityHandler,
  MAX_CONCURRENT_REQUESTS,
} from './get-availability.handler';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let client: FakeAlquilaTuCanchaClient;

  beforeEach(() => {
    client = new FakeAlquilaTuCanchaClient();
    handler = new GetAvailabilityHandler(client);
  });

  it('returns the availability', async () => {
    const club = buildClub({ id: 1 });
    const court = buildCourt({ id: 1 });
    client.clubs = {
      '123': [club],
    };
    client.courts = {
      '1': [court],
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
      { ...club, courts: [{ ...court, available: [] }] },
    ]);
  });
});

// Agregado por Iván Bazán: specs de la Fase 2. El fan-out pasó de secuencial a paralelo con
// concurrencia acotada, y eso introduce tres riesgos que estos tests fijan: que en realidad no
// paralelice, que se pase del tope, y que el reensamblado mezcle datos cuando las respuestas
// llegan desordenadas. El control es por promesas diferidas, no por temporizadores: sin `sleep()`,
// determinista, y no mide tiempo (medir latencia en un unit test es una fuente de flakiness).
describe('GetAvailabilityHandler — paralelización del fan-out', () => {
  const PLACE_ID = '123';
  const DATE = moment('2022-12-05').toDate();
  const query = () => new GetAvailabilityQuery(PLACE_ID, DATE);

  it('pide las canchas de todos los clubes en paralelo, no club por club', async () => {
    const client = new ProbeClient(buildClubs(3), buildCourtsByClub(3, 1));
    const handler = new GetAvailabilityHandler(client);

    const pending = handler.execute(query());
    await flush();

    // El código secuencial anterior habría llamado sólo al club 1 en este punto.
    expect(client.courtCalls).toEqual([1, 2, 3]);

    client.releaseAll();
    await flush();
    client.releaseAll();
    await pending;
  });

  it('pide los slots de todas las canchas de todos los clubes en una sola tanda', async () => {
    const client = new ProbeClient(buildClubs(2), buildCourtsByClub(2, 2));
    const handler = new GetAvailabilityHandler(client);

    const pending = handler.execute(query());
    await flush();
    client.releaseAll();
    await flush();

    // Las 4 llamadas salen juntas: ni serializadas por club ni por cancha.
    expect(client.slotCalls).toEqual(['1_101', '1_102', '2_201', '2_202']);

    client.releaseAll();
    await pending;
  });

  it(`nunca supera ${MAX_CONCURRENT_REQUESTS} requests en vuelo`, async () => {
    const clubCount = MAX_CONCURRENT_REQUESTS + 4;
    const client = new ProbeClient(buildClubs(clubCount), {});
    const handler = new GetAvailabilityHandler(client);

    const pending = handler.execute(query());
    await flush();

    expect(client.courtCalls).toHaveLength(MAX_CONCURRENT_REQUESTS);
    expect(client.peakInFlight).toBe(MAX_CONCURRENT_REQUESTS);

    client.releaseAll();
    await flush();
    expect(client.courtCalls).toHaveLength(clubCount);

    client.releaseAll();
    await pending;
    expect(client.peakInFlight).toBe(MAX_CONCURRENT_REQUESTS);
  });

  it('conserva el orden y no cruza datos aunque las respuestas lleguen al revés', async () => {
    const client = new ProbeClient(buildClubs(3), buildCourtsByClub(3, 2));
    const handler = new GetAvailabilityHandler(client);

    const pending = handler.execute(query());
    await flush();
    // LIFO: el último club pedido responde primero, el orden de resolución queda invertido
    // respecto del de llegada. Es la condición que rompe un reensamblado hecho con `push`.
    client.releaseAll('lifo');
    await flush();
    client.releaseAll('lifo');

    const result = await pending;

    expect(result.map((club) => club.id)).toEqual([1, 2, 3]);
    expect(result.map((club) => club.courts.map((court) => court.id))).toEqual([
      [101, 102],
      [201, 202],
      [301, 302],
    ]);
    // Cada cancha conserva SUS slots: el probe marca cada slot con el id de su cancha, así que
    // un cruce de índices se ve acá y no en el e2e tres fases más adelante.
    expect(
      result.map((club) =>
        club.courts.map((court) => court.available[0].price),
      ),
    ).toEqual([
      [101, 102],
      [201, 202],
      [301, 302],
    ]);
  });

  it('devuelve courts vacío para un club sin canchas, sin romper el resto', async () => {
    const client = new ProbeClient(buildClubs(2), { 1: buildCourts(1, 1) });
    const handler = new GetAvailabilityHandler(client);

    const pending = handler.execute(query());
    await flush();
    client.releaseAll();
    await flush();
    client.releaseAll();

    const result = await pending;

    expect(result[0].courts).toHaveLength(1);
    expect(result[1].courts).toEqual([]);
  });
});

// Agregado por Iván Bazán: vacía la cola de microtasks. Con esto los tests observan el estado
// justo después de que el handler despachó todo lo que podía despachar, sin esperar tiempo real.
const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

function buildClubs(count: number): Club[] {
  return Array.from({ length: count }, (_, index) =>
    buildClub({ id: index + 1, name: `Club ${index + 1}` }),
  );
}

// Agregado por Iván Bazán: ids de cancha derivados del club (club 2 ⇒ 201, 202) para que un
// cruce de datos entre clubes sea visible en la aserción en vez de pasar desapercibido.
function buildCourts(clubId: number, count: number): Court[] {
  return Array.from({ length: count }, (_, index) =>
    buildCourt({ id: clubId * 100 + index + 1, name: `Cancha ${index + 1}` }),
  );
}

function buildCourtsByClub(
  clubCount: number,
  courtsPerClub: number,
): Record<number, Court[]> {
  const byClub: Record<number, Court[]> = {};
  for (let clubId = 1; clubId <= clubCount; clubId++) {
    byClub[clubId] = buildCourts(clubId, courtsPerClub);
  }
  return byClub;
}

// Agregado por Iván Bazán: fake que registra el orden de las llamadas y mantiene cada una colgada
// hasta que el test la libera. Eso permite observar cuántas requests hay en vuelo simultáneamente
// —lo que la Fase 2 tiene que garantizar— sin depender de tiempos reales.
class ProbeClient implements AlquilaTuCanchaClient {
  readonly courtCalls: number[] = [];
  readonly slotCalls: string[] = [];
  peakInFlight = 0;

  private inFlight = 0;
  private pending: Array<() => void> = [];

  constructor(
    private readonly clubsList: Club[],
    private readonly courtsByClubId: Record<number, Court[]>,
  ) {}

  async getClubs(): Promise<Club[]> {
    return this.clubsList;
  }

  async getCourts(clubId: number): Promise<Court[]> {
    this.courtCalls.push(clubId);
    await this.gate();
    return this.courtsByClubId[clubId] ?? [];
  }

  async getAvailableSlots(clubId: number, courtId: number): Promise<Slot[]> {
    this.slotCalls.push(`${clubId}_${courtId}`);
    await this.gate();
    return [buildSlot(courtId)];
  }

  releaseAll(order: 'fifo' | 'lifo' = 'fifo'): void {
    const waiting = this.pending;
    this.pending = [];
    if (order === 'lifo') {
      waiting.reverse();
    }
    waiting.forEach((resolve) => resolve());
  }

  private async gate(): Promise<void> {
    this.inFlight++;
    this.peakInFlight = Math.max(this.peakInFlight, this.inFlight);
    await new Promise<void>((resolve) => this.pending.push(resolve));
    this.inFlight--;
  }
}

// Agregado por Iván Bazán: el `price` lleva el id de la cancha para poder rastrear a qué cancha
// pertenece cada slot en el resultado final.
function buildSlot(courtId: number): Slot {
  return {
    price: courtId,
    duration: 60,
    datetime: '2022-12-05 10:00',
    start: '10:00',
    end: '11:00',
    _priority: 0,
  };
}

// Agregado por Iván Bazán: builders de fixtures — los modelos ya no son `{ id }`, y repetir
// 14 campos inline en cada test enterraría la aserción. Sin `courts`/`available` a propósito:
// GET /clubs y GET /clubs/:id/courts los omiten, y es el handler el que los completa.
function buildClub(overrides: Partial<Club> = {}): Club {
  return {
    id: 1,
    permalink: 'club-1',
    name: 'Club 1',
    logo: 'logo.png',
    logo_url: 'https://example.test/logo.png',
    background: 'bg.png',
    background_url: 'https://example.test/bg.png',
    location: {
      name: 'Chacabuco 1939',
      city: 'Rosario',
      lat: '-32.9630067',
      lng: '-60.6262701',
    },
    zone: {
      id: 20,
      name: 'Rosario',
      full_name: 'Rosario, Santa Fe, Argentina',
      placeid: '123',
      country: { id: 1, name: 'Argentina', iso_code: 'ar' },
    },
    props: { sponsor: false, favorite: false, stars: '5.00', payment: false },
    attributes: ['showers', 'parking'],
    openhours: [{ day_of_week: 6, open_time: 9, close_time: 24, open: true }],
    _priority: 0,
    ...overrides,
  };
}

function buildCourt(overrides: Partial<Court> = {}): Court {
  return {
    id: 1,
    name: 'Cancha 1',
    attributes: {
      floor: 'synthetic',
      light: true,
      roofed: true,
      beelup: false,
    },
    sports: [
      {
        id: 2,
        parent_id: 1,
        name: 'FOOTBALL5',
        players_max: 10,
        order: 0,
        default_duration: 60,
        divisible_duration: 30,
        icon: 'football5.png',
        pivot: { court_id: 1, sport_id: 2, enabled: 1 },
      },
    ],
    ...overrides,
  };
}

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

import { Logger } from '@nestjs/common';

import { Slot } from '../../domain/model/slot';
import { CacheStore } from '../../domain/ports/cache.store';
import { dateKeyWindow, toDateKey } from '../../shared/date/date-key';
import { IndexedCacheInvalidator } from './cache-invalidator';
import { cacheKeys, cacheTtlSeconds } from './cache-keys';
import { InMemoryCacheStore } from './in-memory-cache.store';

// Agregado por Iván Bazán: specs de la invalidación (Fase 5). Todas las claves esperadas se
// construyen con `cacheKeys` — nunca a mano. Si el test las escribiera literales, cometería el
// mismo error de tipeo que el código y pasaría sin detectar nada: es exactamente el bug que el
// módulo único de claves existe para evitar.

const CLUB_ID = 578;
const COURT_ID = 1786;
const PLACE_ID = 'ChIJW9fXNZNTtpURV6VYAumGQOw';

// La fecha que consulta el e2e provisto. Está FUERA de la ventana `hoy … hoy+7`, y ese es
// justamente el punto del hecho 3 de la sección 5.2.
const FECHA_DEL_E2E = '2022-08-19';

// La fecha del dato crudo del mock: la que viene dentro de `slot.datetime` en los eventos
// `booking_*`. Nunca es una fecha que un usuario consulte.
const FECHA_CRUDA_DEL_EVENTO = '2022-08-20';

describe('IndexedCacheInvalidator', () => {
  let store: InMemoryCacheStore;
  let invalidator: IndexedCacheInvalidator;

  beforeEach(() => {
    store = new InMemoryCacheStore();
    invalidator = new IndexedCacheInvalidator(store);
  });

  const cachearSlots = async (date: string) => {
    await store.set(
      cacheKeys.slots(CLUB_ID, COURT_ID, date),
      [{ price: 4000 } as Slot],
      cacheTtlSeconds.slots,
    );
    await store.addToSet(
      cacheKeys.slotDates(CLUB_ID, COURT_ID),
      toDateKey(date),
      cacheTtlSeconds.index,
    );
  };

  describe('invalidateCourtSlots', () => {
    // Agregado por Iván Bazán: HECHO 2 de la sección 5.2. `court.available` es un único array
    // compartido y `booked` es un flag sobre ese objeto, así que el mock no guarda disponibilidad
    // por fecha: reservar un slot baja el conteo de TODAS las fechas a la vez. `/test` usa el mismo
    // filtro, así que el oráculo se comporta igual y el caché tiene que reproducirlo.
    it('invalida TODAS las fechas cacheadas de la cancha, no una sola', async () => {
      await cachearSlots('2022-08-19');
      await cachearSlots('2022-08-20');
      await cachearSlots('2022-08-21');

      await invalidator.invalidateCourtSlots(CLUB_ID, COURT_ID);

      for (const fecha of ['2022-08-19', '2022-08-20', '2022-08-21']) {
        await expect(
          store.get(cacheKeys.slots(CLUB_ID, COURT_ID, fecha)),
        ).resolves.toBeNull();
      }
    });

    // Agregado por Iván Bazán: HECHO 3. El e2e provisto consulta 2022-08-19, que está fuera de
    // `hoy … hoy+7`. Una invalidación que enumerara esa ventana dejaría esta clave stale hasta el
    // TTL y el gate de correctitud se caería por una fecha que la enumeración no puede alcanzar.
    it('invalida una fecha fuera de la ventana hoy … hoy+7', async () => {
      await cachearSlots(FECHA_DEL_E2E);
      expect(dateKeyWindow(new Date(), 8)).not.toContain(FECHA_DEL_E2E);

      await invalidator.invalidateCourtSlots(CLUB_ID, COURT_ID);

      await expect(
        store.get(cacheKeys.slots(CLUB_ID, COURT_ID, FECHA_DEL_E2E)),
      ).resolves.toBeNull();
    });

    // Agregado por Iván Bazán: HECHO 1. La fecha del evento viene del dato crudo (2022-08-20); la
    // del usuario se inyecta recién al leer (`mock/data/index.js:103` hace un `replace`). Si la
    // invalidación derivara la clave de `slot.datetime`, borraría una clave vacía y dejaría intacta
    // la que el usuario realmente consulta. Acá se cachea 2022-08-20 SIN indexarla, simulando esa
    // divergencia: si sobrevive, es prueba de que la decisión se toma por índice y no por el evento.
    it('decide por el índice, no por la fecha que trae el evento', async () => {
      await cachearSlots(FECHA_DEL_E2E);
      await store.set(
        cacheKeys.slots(CLUB_ID, COURT_ID, FECHA_CRUDA_DEL_EVENTO),
        [{ price: 1 } as Slot],
        cacheTtlSeconds.slots,
      );

      await invalidator.invalidateCourtSlots(CLUB_ID, COURT_ID);

      await expect(
        store.get(cacheKeys.slots(CLUB_ID, COURT_ID, FECHA_DEL_E2E)),
      ).resolves.toBeNull();
      await expect(
        store.get(cacheKeys.slots(CLUB_ID, COURT_ID, FECHA_CRUDA_DEL_EVENTO)),
      ).resolves.not.toBeNull();
    });

    it('no toca los estáticos del club ni de las canchas', async () => {
      await cachearSlots(FECHA_DEL_E2E);
      await store.set(cacheKeys.clubs(PLACE_ID), [], cacheTtlSeconds.clubs);
      await store.set(cacheKeys.courts(CLUB_ID), [], cacheTtlSeconds.courts);

      await invalidator.invalidateCourtSlots(CLUB_ID, COURT_ID);

      await expect(store.get(cacheKeys.clubs(PLACE_ID))).resolves.toEqual([]);
      await expect(store.get(cacheKeys.courts(CLUB_ID))).resolves.toEqual([]);
    });

    it('es idempotente: invalidar dos veces no rompe nada', async () => {
      await cachearSlots(FECHA_DEL_E2E);

      await invalidator.invalidateCourtSlots(CLUB_ID, COURT_ID);
      await expect(
        invalidator.invalidateCourtSlots(CLUB_ID, COURT_ID),
      ).resolves.toBeUndefined();
    });

    // Agregado por Iván Bazán: sin índice se cae al respaldo de 8 días. Con el invariante de TTL
    // vigente (índices 7200s > slots 60s) esto normalmente significa "nadie consultó esta cancha";
    // el respaldo existe para el caso en que Redis desaloje el índice por presión de memoria y los
    // slots sigan vivos.
    it('sin índice, enumera la ventana de 8 días como respaldo', async () => {
      const hoy = dateKeyWindow(new Date(), 1)[0];
      await store.set(
        cacheKeys.slots(CLUB_ID, COURT_ID, hoy),
        [{ price: 4000 } as Slot],
        cacheTtlSeconds.slots,
      );

      await invalidator.invalidateCourtSlots(CLUB_ID, COURT_ID);

      await expect(
        store.get(cacheKeys.slots(CLUB_ID, COURT_ID, hoy)),
      ).resolves.toBeNull();
    });
  });

  describe('invalidateClubCourts', () => {
    it('borra la lista de canchas del club sin tocar los slots', async () => {
      await store.set(cacheKeys.courts(CLUB_ID), [], cacheTtlSeconds.courts);
      await cachearSlots(FECHA_DEL_E2E);

      await invalidator.invalidateClubCourts(CLUB_ID);

      await expect(store.get(cacheKeys.courts(CLUB_ID))).resolves.toBeNull();
      await expect(
        store.get(cacheKeys.slots(CLUB_ID, COURT_ID, FECHA_DEL_E2E)),
      ).resolves.not.toBeNull();
    });
  });

  describe('invalidateClubStatic', () => {
    it('resuelve el placeId por índice inverso y borra la lista de clubes', async () => {
      await store.set(cacheKeys.clubs(PLACE_ID), [], cacheTtlSeconds.clubs);
      await store.set(
        cacheKeys.clubPlace(CLUB_ID),
        PLACE_ID,
        cacheTtlSeconds.index,
      );

      await invalidator.invalidateClubStatic(CLUB_ID);

      await expect(store.get(cacheKeys.clubs(PLACE_ID))).resolves.toBeNull();
    });

    it('sin índice inverso no puede adivinar el placeId: no-op, sin excepción', async () => {
      await store.set(cacheKeys.clubs(PLACE_ID), [], cacheTtlSeconds.clubs);

      await expect(
        invalidator.invalidateClubStatic(CLUB_ID),
      ).resolves.toBeUndefined();
      await expect(store.get(cacheKeys.clubs(PLACE_ID))).resolves.toEqual([]);
    });
  });

  describe('invalidateAllClubSlots', () => {
    it('enumera las canchas por índice e invalida los slots de todas', async () => {
      const otraCancha = 1787;
      await store.set(
        cacheKeys.courtIds(CLUB_ID),
        [COURT_ID, otraCancha],
        cacheTtlSeconds.index,
      );
      await cachearSlots(FECHA_DEL_E2E);
      await store.set(
        cacheKeys.slots(CLUB_ID, otraCancha, FECHA_DEL_E2E),
        [{ price: 1 } as Slot],
        cacheTtlSeconds.slots,
      );
      await store.addToSet(
        cacheKeys.slotDates(CLUB_ID, otraCancha),
        FECHA_DEL_E2E,
        cacheTtlSeconds.index,
      );

      await invalidator.invalidateAllClubSlots(CLUB_ID);

      await expect(
        store.get(cacheKeys.slots(CLUB_ID, COURT_ID, FECHA_DEL_E2E)),
      ).resolves.toBeNull();
      await expect(
        store.get(cacheKeys.slots(CLUB_ID, otraCancha, FECHA_DEL_E2E)),
      ).resolves.toBeNull();
    });

    it('sin idx:court-ids no puede enumerar canchas: no-op, sin excepción', async () => {
      await expect(
        invalidator.invalidateAllClubSlots(CLUB_ID),
      ).resolves.toBeUndefined();
    });
  });

  // Agregado por Iván Bazán: regresión de un bug encontrado probando el sistema de punta a punta.
  //
  // Al recrearse el contenedor de Redis, la conexión moría; como el store usa
  // `enableOfflineQueue: false`, el comando siguiente rechazaba al instante. El rechazo subía por
  // el invalidador hasta el handler de evento, y el EventBus de Nest CQRS no traga los rechazos de
  // sus handlers: quedaba como unhandled rejection y Node terminaba el proceso. Un hipo de Redis
  // mataba la API entera, de forma permanente.
  //
  // Estos tests fijan la única propiedad que lo evita: el invalidador NUNCA lanza. Se prueban los
  // cuatro métodos, porque cualquiera puede ser el primero en tocar el caché tras una desconexión.
  describe('un caché caído nunca debe tumbar la API', () => {
    let caido: IndexedCacheInvalidator;

    beforeEach(() => {
      caido = new IndexedCacheInvalidator(storeRoto());
    });

    it('invalidateCourtSlots absorbe el fallo', async () => {
      await expect(
        caido.invalidateCourtSlots(CLUB_ID, COURT_ID),
      ).resolves.toBeUndefined();
    });

    it('invalidateClubCourts absorbe el fallo', async () => {
      await expect(
        caido.invalidateClubCourts(CLUB_ID),
      ).resolves.toBeUndefined();
    });

    it('invalidateClubStatic absorbe el fallo', async () => {
      await expect(
        caido.invalidateClubStatic(CLUB_ID),
      ).resolves.toBeUndefined();
    });

    it('invalidateAllClubSlots absorbe el fallo', async () => {
      await expect(
        caido.invalidateAllClubSlots(CLUB_ID),
      ).resolves.toBeUndefined();
    });

    it('deja constancia en warn: degradar en silencio sería peor que fallar', async () => {
      const warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);

      await caido.invalidateCourtSlots(CLUB_ID, COURT_ID);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('TTL');
      warn.mockRestore();
    });

    // Agregado por Iván Bazán: un fallo produce UN warning, no uno por cancha. Por eso
    // invalidateAllClubSlots llama a la versión interna y no a la pública.
    it('un solo fallo produce un solo warning, aunque el club tenga varias canchas', async () => {
      const store = new InMemoryCacheStore();
      await store.set(cacheKeys.courtIds(CLUB_ID), [1, 2, 3], 60);
      // A partir de acá toda lectura de conjunto falla, como haría un Redis que se desconecta.
      store.membersOf = () => Promise.reject(new Error('redis caído'));

      const warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);

      await new IndexedCacheInvalidator(store).invalidateAllClubSlots(CLUB_ID);

      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });
  });
});

// Agregado por Iván Bazán: store que falla en toda operación, como un Redis inalcanzable.
function storeRoto(): CacheStore {
  const fallar = () => Promise.reject(new Error('redis caído'));
  return {
    get: fallar,
    set: fallar,
    del: fallar,
    addToSet: fallar,
    membersOf: fallar,
  } as unknown as CacheStore;
}

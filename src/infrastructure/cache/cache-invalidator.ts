import { Inject, Injectable, Logger } from '@nestjs/common';

import { CACHE_STORE, CacheStore } from '../../domain/ports/cache.store';
import { CacheInvalidator } from '../../domain/ports/cache-invalidator';
import { dateKeyWindow } from '../../shared/date/date-key';
import { cacheKeys } from './cache-keys';

// Agregado por Iván Bazán: cuántos días enumera el fallback cuando no hay índice de fechas.
// La regla del challenge acota las consultas a los próximos 7 días; el octavo es margen por borde
// de zona horaria (una consulta hecha a las 23:50 en UTC-3 cae en el día siguiente en UTC).
const FALLBACK_WINDOW_DAYS = 8;

// Agregado por Iván Bazán: implementación de la invalidación (Fase 5).
//
// Toda la lógica de la sección 5.2 del roadmap vive acá, y se apoya en los tres índices que el
// decorator de la Fase 3 ya puebla. Habla con el puerto CacheStore, no con ioredis: es agnóstica
// del backend y sus tests corren contra un store en memoria.
@Injectable()
export class IndexedCacheInvalidator implements CacheInvalidator {
  private readonly logger = new Logger(IndexedCacheInvalidator.name);

  constructor(
    @Inject(CACHE_STORE)
    private readonly cache: CacheStore,
  ) {}

  // Agregado por Iván Bazán: invalida los slots de una cancha en todas las fechas CACHEADAS.
  //
  // Tres hechos verificados contra el mock explican por qué no recibe una fecha (sección 5.2):
  //
  // 1. El evento nunca trae una fecha que un usuario consulte. `bookOrCancelRandomSlot`
  //    (mock/server.js:204) manda el objeto crudo de `court.available`, fechado 2022-08-20; la
  //    fecha del usuario se inyecta recién al LEER (`mock/data/index.js:103` hace un `replace`).
  //    Derivar la clave de `slot.datetime` borraría una clave vacía y dejaría el caché real stale.
  //
  // 2. Aunque la fecha viniera bien, una sola no alcanza: `court.available` es un único array
  //    compartido y `booked` es un flag sobre ese objeto, así que el mock no guarda disponibilidad
  //    por fecha. Reservar un slot baja el conteo de TODAS las fechas a la vez, y `/test` usa el
  //    mismo filtro — el oráculo se comporta igual y el caché tiene que reproducirlo.
  //
  // 3. Enumerar `hoy … hoy+7` tampoco alcanza: el e2e provisto consulta 2022-08-19, fuera de esa
  //    ventana. Se invalidan las fechas que el índice dice que existen, ni más ni menos.
  async invalidateCourtSlots(clubId: number, courtId: number): Promise<void> {
    await this.safely(
      `los slots de la cancha ${courtId} (club ${clubId})`,
      () => this.doInvalidateCourtSlots(clubId, courtId),
    );
  }

  async invalidateClubCourts(clubId: number): Promise<void> {
    await this.safely(`las canchas del club ${clubId}`, () =>
      this.cache.del([cacheKeys.courts(clubId)]),
    );
  }

  // Agregado por Iván Bazán: los clubes se cachean por `placeId` y el evento trae `clubId`, así que
  // el índice inverso es el ÚNICO camino de vuelta. Sin él no hay nada que hacer: no se puede
  // adivinar el placeId, y el TTL queda como red de seguridad.
  async invalidateClubStatic(clubId: number): Promise<void> {
    await this.safely(`el estático del club ${clubId}`, async () => {
      const placeId = await this.cache.get<string>(cacheKeys.clubPlace(clubId));
      if (placeId === null) {
        this.logger.debug(
          `Sin idx:club-place para el club ${clubId}: no hay lista de clubes cacheada que invalidar`,
        );
        return;
      }
      await this.cache.del([cacheKeys.clubs(placeId)]);
    });
  }

  async invalidateAllClubSlots(clubId: number): Promise<void> {
    await this.safely(
      `los slots de todas las canchas del club ${clubId}`,
      async () => {
        const courtIds = await this.cache.get<number[]>(
          cacheKeys.courtIds(clubId),
        );
        if (courtIds === null) {
          this.logger.debug(
            `Sin idx:court-ids para el club ${clubId}: no hay canchas cacheadas cuyos slots invalidar`,
          );
          return;
        }
        // Se llama a la versión interna, no a la pública: si fuera la pública, un Redis caído
        // produciría un warning por cancha además del de este método. Un fallo, un log.
        // En paralelo porque son canchas independientes y el store no tiene por qué serializarlas.
        await Promise.all(
          courtIds.map((courtId) =>
            this.doInvalidateCourtSlots(clubId, courtId),
          ),
        );
      },
    );
  }

  // Agregado por Iván Bazán: ÚNICO punto donde se absorben los fallos del caché, y la razón por la
  // que existe es un bug real encontrado probando el sistema de punta a punta.
  //
  // Qué pasaba: al recrearse el contenedor de Redis, la conexión del store moría. Como el store usa
  // `enableOfflineQueue: false`, el siguiente comando rechazaba al instante. Ese rechazo subía por
  // el invalidador hasta el handler de evento, y el EventBus de Nest CQRS **no traga los rechazos
  // de sus handlers**: quedaba como unhandled promise rejection y Node (≥15) terminaba el proceso.
  // Resultado: un hipo de Redis mataba la API entera, de forma permanente y sin reinicio.
  //
  // El decorator de lectura ya degradaba así ante un caché caído; esta protección faltaba en el
  // camino de invalidación, que es el que corre dentro de un handler de eventos.
  //
  // Por qué es seguro no propagar: no poder invalidar no corrompe nada, sólo deja una clave
  // vigente más tiempo del ideal. **Toda clave lleva TTL justamente para este caso**, así que el
  // peor escenario es servir datos algo desactualizados por unos segundos — que es exactamente lo
  // que el enunciado prefiere frente a no responder.
  //
  // Se loguea en `warn` y no en `debug`: a diferencia de un índice ausente (que es el camino normal
  // para una cancha que nadie consultó), un caché inalcanzable SÍ es una anomalía que hay que ver.
  private async safely(
    queSeInvalidaba: string,
    tarea: () => Promise<void>,
  ): Promise<void> {
    try {
      await tarea();
    } catch (error) {
      this.logger.warn(
        `No se pudieron invalidar ${queSeInvalidaba}: ${messageOf(error)}. ` +
          'Las claves quedan vigentes hasta que venza su TTL.',
      );
    }
  }

  private async doInvalidateCourtSlots(
    clubId: number,
    courtId: number,
  ): Promise<void> {
    const dates = await this.cachedDatesFor(clubId, courtId);
    await this.cache.del(
      dates.map((date) => cacheKeys.slots(clubId, courtId, date)),
    );
  }

  // Agregado por Iván Bazán: fechas realmente cacheadas de la cancha, con fallback.
  //
  // Sobre el nivel de log: el roadmap pedía `warn` acá, y lo bajé a `debug` a propósito. Con el
  // invariante de TTL vigente (índices 7200s > slots 60s) un índice vacío significa, en el caso
  // normal, que NADIE consultó esa cancha todavía — y los eventos del mock apuntan a canchas al
  // azar, así que ese es el camino frecuente, no una anomalía. Loguearlo en `warn` ahogaría los
  // warnings reales en ruido.
  //
  // El fallback igual se conserva porque hay un escenario donde el índice puede faltar con slots
  // todavía vivos: la eviction de Redis por presión de memoria (`allkeys-lru` desaloja sin mirar
  // TTL). Es defensa en profundidad, no el camino esperado.
  private async cachedDatesFor(
    clubId: number,
    courtId: number,
  ): Promise<string[]> {
    const dates = await this.cache.membersOf(
      cacheKeys.slotDates(clubId, courtId),
    );
    if (dates.length > 0) {
      return dates;
    }

    this.logger.debug(
      `Sin idx:slot-dates para ${clubId}/${courtId}: se enumeran ` +
        `${FALLBACK_WINDOW_DAYS} días como respaldo`,
    );
    return dateKeyWindow(new Date(), FALLBACK_WINDOW_DAYS);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

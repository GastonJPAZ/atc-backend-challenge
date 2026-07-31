import { Inject, Injectable, Logger } from '@nestjs/common';

import { CACHE_STORE, CacheStore } from '../../domain/ports/cache.store';
import { CacheInvalidator } from '../../domain/ports/cache-invalidator';
import { dateKeyWindow } from '../../shared/date/date-key';
import { cacheKeys } from './cache-keys';

// Agregado por Iván Bazán: 7 días por la regla del challenge + 1 de margen por borde de zona
// horaria (una consulta a las 23:50 en UTC-3 cae en el día siguiente en UTC).
const FALLBACK_WINDOW_DAYS = 8;

// Agregado por Iván Bazán: invalidación apoyada en los tres índices inversos que puebla el
// decorator de caché. Habla con el puerto CacheStore y no con ioredis, así que es agnóstica del
// backend y sus tests corren contra un store en memoria.
@Injectable()
export class IndexedCacheInvalidator implements CacheInvalidator {
  private readonly logger = new Logger(IndexedCacheInvalidator.name);

  constructor(
    @Inject(CACHE_STORE)
    private readonly cache: CacheStore,
  ) {}

  // Agregado por Iván Bazán: invalida los slots de una cancha en todas las fechas CACHEADAS, y no
  // en la fecha del evento. Tres hechos verificados contra el mock lo justifican:
  //
  // 1. El evento manda el slot crudo de `court.available`, fechado 2022-08-20; la fecha del usuario
  //    se inyecta recién al LEER (`mock/data/index.js:103`). Derivarla del evento borraría una
  //    clave inexistente y dejaría el caché real desactualizado hasta el TTL.
  // 2. Una sola fecha no alcanzaría igual: `court.available` es un array compartido y `booked` un
  //    flag sobre él, así que reservar baja el conteo de TODAS las fechas a la vez.
  // 3. Enumerar `hoy … hoy+7` tampoco: el e2e provisto consulta 2022-08-19, fuera de esa ventana.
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
        await Promise.all(
          courtIds.map((courtId) =>
            this.doInvalidateCourtSlots(clubId, courtId),
          ),
        );
      },
    );
  }

  // Agregado por Iván Bazán: único punto donde se absorben los fallos del caché. Existe por un bug
  // real: al morir la conexión a Redis, el rechazo subía hasta el handler de evento, y el EventBus
  // de Nest CQRS no traga los rechazos de sus handlers — quedaba como unhandled rejection y Node
  // terminaba el proceso. Un hipo de Redis mataba la API entera.
  //
  // No propagar es seguro porque no poder invalidar no corrompe nada: sólo deja una clave vigente
  // más tiempo del ideal, y toda clave lleva TTL justamente para este caso.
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

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CACHE_STORE, CacheStore } from '../../domain/ports/cache.store';
import { toDateKey } from '../../shared/date/date-key';
import { CLOCK, Clock, systemClock } from '../../shared/resilience/clock';
import { cacheKeys, cacheTtlSeconds } from '../cache/cache-keys';

// Agregado por Iván Bazán: sobre de todo valor cacheado. `v` = valor, `f` = hasta cuándo se
// considera FRESCO (epoch ms). Nombres de una letra porque se serializan en cada clave.
interface EntradaCacheada<T> {
  v: T;
  f: number;
}

// Agregado por Iván Bazán: token del client envuelto. El decorator depende del PUERTO y no de la
// clase concreta; con un token aparte, `app.module` arma la cadena sin que ninguna punta se entere.
export const ATC_UPSTREAM_CLIENT = 'ATC_UPSTREAM_CLIENT';

// Agregado por Iván Bazán: caché read-through como DECORATOR del puerto. El handler es dominio y no
// tiene por qué saber que existe un caché: implementando la misma interfaz, `GetAvailabilityHandler`
// no cambió ni una línea al incorporar Redis y la arquitectura hexagonal se mantiene intacta.
@Injectable()
export class CachingAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private readonly logger = new Logger(CachingAlquilaTuCanchaClient.name);

  // Agregado por Iván Bazán: single-flight. Sin esto, N búsquedas concurrentes en frío del mismo
  // placeId disparan N fan-outs idénticos (estampida de caché), porque el caché recién sirve
  // DESPUÉS de que la primera termine. Con 24 requests por búsqueda y 60/min de presupuesto, dos
  // búsquedas simultáneas ya alcanzan para empezar a comer 429.
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(ATC_UPSTREAM_CLIENT)
    private readonly upstream: AlquilaTuCanchaClient,
    @Inject(CACHE_STORE)
    private readonly cache: CacheStore,
    @Optional()
    @Inject(CLOCK)
    private readonly clock: Clock = systemClock,
  ) {}

  async getClubs(placeId: string): Promise<Club[]> {
    return this.readThrough(
      cacheKeys.clubs(placeId),
      cacheTtlSeconds.clubs,
      () => this.upstream.getClubs(placeId),
      (clubs) =>
        Promise.all(
          clubs.map((club) =>
            this.cache.set(
              cacheKeys.clubPlace(club.id),
              placeId,
              cacheTtlSeconds.index,
            ),
          ),
        ).then(() => undefined),
    );
  }

  async getCourts(clubId: number): Promise<Court[]> {
    return this.readThrough(
      cacheKeys.courts(clubId),
      cacheTtlSeconds.courts,
      () => this.upstream.getCourts(clubId),
      (courts) =>
        this.cache.set(
          cacheKeys.courtIds(clubId),
          courts.map((court) => court.id),
          cacheTtlSeconds.index,
        ),
    );
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.readThrough(
      cacheKeys.slots(clubId, courtId, date),
      cacheTtlSeconds.slots,
      () => this.upstream.getAvailableSlots(clubId, courtId, date),
      // Índice de fechas: qué fechas de esta cancha están REALMENTE en caché. El invalidador lo lee
      // para borrar exactamente esas y no una ventana adivinada de 8 días.
      () =>
        this.cache.addToSet(
          cacheKeys.slotDates(clubId, courtId),
          toDateKey(date),
          cacheTtlSeconds.index,
        ),
    );
  }

  private async readThrough<T>(
    key: string,
    freshnessSeconds: number,
    fetchUpstream: () => Promise<T>,
    updateIndex: (value: T) => Promise<void>,
  ): Promise<T> {
    const entrada = await this.readCache<EntradaCacheada<T>>(key);

    if (entrada !== null && entrada.f > this.clock.now()) {
      return entrada.v;
    }

    return this.singleFlight(key, async () => {
      try {
        const fresh = await fetchUpstream();
        await this.writeCache(key, fresh, freshnessSeconds, updateIndex);
        return fresh;
      } catch (error) {
        // Agregado por Iván Bazán: FALLBACK A STALE — implementa la regla del enunciado "es
        // preferible devolver resultados desactualizados que no devolver nada". El valor vencido
        // sigue en Redis porque la retención (24h) es mucho mayor que la frescura. Sólo se propaga
        // el error cuando no hay absolutamente nada guardado.
        if (entrada !== null) {
          this.logger.warn(
            `${key}: el upstream falló (${messageOf(
              error,
            )}); se sirve el valor cacheado vencido`,
          );
          return entrada.v;
        }
        throw error;
      }
    });
  }

  private singleFlight<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }
    const running = task().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, running);
    return running;
  }

  private async readCache<T>(key: string): Promise<T | null> {
    try {
      return await this.cache.get<T>(key);
    } catch (error) {
      this.logger.warn(`No se pudo leer ${key} del caché: ${messageOf(error)}`);
      return null;
    }
  }

  private async writeCache<T>(
    key: string,
    value: T,
    freshnessSeconds: number,
    updateIndex: (value: T) => Promise<void>,
  ): Promise<void> {
    try {
      // La frescura viaja DENTRO del valor y la clave se guarda con la retención larga: así el TTL
      // de Redis pasa de significar "hasta cuándo sirve" a "hasta cuándo se conserva por las
      // dudas". Es lo que habilita el fallback a stale sin tocar el contrato de CacheStore.
      const entrada: EntradaCacheada<T> = {
        v: value,
        f: this.clock.now() + freshnessSeconds * 1000,
      };
      await this.cache.set(key, entrada, cacheTtlSeconds.retention);
      await updateIndex(value);
    } catch (error) {
      this.logger.warn(
        `No se pudo guardar ${key} en el caché: ${messageOf(error)}`,
      );
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

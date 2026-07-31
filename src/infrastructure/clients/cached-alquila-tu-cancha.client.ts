import { Inject, Injectable, Logger } from '@nestjs/common';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { Zone } from '../../domain/model/zone';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import {
  FRESHNESS_REPORTER,
  FreshnessReporter,
} from '../../domain/ports/freshness-reporter';
import { CACHE_REPOSITORY, CacheRepository } from '../cache/cache.repository';
import { cacheKeys } from '../cache/cache-keys';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

/**
 * TTLs en segundos.
 *
 * Los eventos de la API mock son los que mantienen el cache fresco; estos TTLs
 * son la red de seguridad por si un evento se pierde (la mock hace un POST y
 * no reintenta). Por eso la disponibilidad, que es lo más volátil, expira
 * bastante antes que los datos estáticos.
 */
export const TTL = {
  zones: 60 * 60 * 24,
  clubs: 60 * 60 * 12,
  courts: 60 * 60 * 12,
  /**
   * Media hora, no cinco minutos: con la invalidación por eventos andando, un
   * TTL corto solo obliga a repreguntar datos que ya sabemos que están bien.
   * Además hace viable el precalentado, que si no no llegaría a refrescar
   * todas las canchas de los próximos 7 días antes de que venzan.
   */
  slots: 60 * 30,
  /** Copia de emergencia para cuando la mock no responde. */
  stale: 60 * 60 * 24 * 8,
};

/**
 * Decora al cliente HTTP con cache, sin que el dominio se entere: implementa
 * el mismo puerto `AlquilaTuCanchaClient`.
 *
 * Aporta tres cosas:
 *  1. Cache en Redis, para no repetir requests contra una API lenta y limitada.
 *  2. Single-flight: N pedidos concurrentes de la misma clave disparan una
 *     sola request al origen (evita el cache stampede).
 *  3. Fallback a datos viejos si el origen falla, en vez de romper la búsqueda.
 */
@Injectable()
export class CachedAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private readonly logger = new Logger(CachedAlquilaTuCanchaClient.name);
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly origin: HTTPAlquilaTuCanchaClient,
    @Inject(CACHE_REPOSITORY) private readonly cache: CacheRepository,
    @Inject(FRESHNESS_REPORTER)
    private readonly freshness: FreshnessReporter,
  ) {}

  getZones(): Promise<Zone[]> {
    return this.cached(cacheKeys.zones(), TTL.zones, () =>
      this.origin.getZones(),
    );
  }

  async getClubs(placeId: string): Promise<Club[]> {
    const clubs = await this.cached(cacheKeys.clubs(placeId), TTL.clubs, () =>
      this.origin.getClubs(placeId),
    );
    await this.indexZone(clubs, placeId);
    return clubs;
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.cached(cacheKeys.courts(clubId), TTL.courts, () =>
      this.origin.getCourts(clubId),
    );
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.cached(cacheKeys.slots(clubId, courtId, date), TTL.slots, () =>
      this.origin.getAvailableSlots(clubId, courtId, date),
    );
  }

  /**
   * Guarda a qué zona pertenece cada club, para que la invalidación por
   * eventos (que solo trae el `clubId`) sepa qué listado tiene que borrar.
   */
  private async indexZone(clubs: Club[], placeId: string): Promise<void> {
    await Promise.all(
      clubs.map((club) =>
        this.cache.set(cacheKeys.clubZone(club.id), placeId, TTL.clubs),
      ),
    );
  }

  private async cached<T>(
    key: string,
    ttl: number,
    fetch: () => Promise<T>,
  ): Promise<T> {
    const hit = await this.cache.get<T>(key);
    if (hit !== undefined) {
      return hit;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending as Promise<T>;
    }

    const request = this.fetchAndStore(key, ttl, fetch).finally(() =>
      this.inFlight.delete(key),
    );
    this.inFlight.set(key, request);
    return request;
  }

  private async fetchAndStore<T>(
    key: string,
    ttl: number,
    fetch: () => Promise<T>,
  ): Promise<T> {
    try {
      const value = await fetch();
      await Promise.all([
        this.cache.set(key, value, ttl),
        this.cache.set(cacheKeys.stale(key), value, TTL.stale),
      ]);
      return value;
    } catch (err) {
      const stale = await this.cache.get<T>(cacheKeys.stale(key));
      if (stale !== undefined) {
        this.freshness.reportStale();
        this.logger.warn(
          `${key}: el origen falló (${
            (err as Error).message
          }), devuelvo datos desactualizados`,
        );
        return stale;
      }
      throw err;
    }
  }
}

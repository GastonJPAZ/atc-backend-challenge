import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club, Zone } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { AvailabilityCache } from '../../domain/ports/availability-cache';
import { CACHE_STORE, CacheStore } from '../cache/cache-store';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

// TTL por defecto del cache, en segundos.
const DEFAULT_CACHE_TTL_SECONDS = 300;

// Prefijos de las claves del cache.
const CLUBS_PREFIX = 'clubs';
const COURTS_PREFIX = 'courts';
const SLOTS_PREFIX = 'slots';

// Clave del listado de zonas.
const ZONES_KEY = 'zones';

// Cache (stale-while-revalidate) sobre el cliente HTTP: sirve lecturas e invalida.
@Injectable()
export class CachedAlquilaTuCanchaClient
  implements AlquilaTuCanchaClient, AvailabilityCache
{
  private readonly logger = new Logger(CachedAlquilaTuCanchaClient.name);
  // Claves con un refresco en curso (evita refrescos duplicados).
  private readonly refreshing = new Set<string>();
  private readonly ttlMs: number;

  constructor(
    private readonly client: HTTPAlquilaTuCanchaClient,
    @Inject(CACHE_STORE) private readonly store: CacheStore,
    config: ConfigService,
  ) {
    const ttlSeconds = config.get<number>(
      'AVAILABILITY_CACHE_TTL_SECONDS',
      DEFAULT_CACHE_TTL_SECONDS,
    );
    this.ttlMs = ttlSeconds * 1000;
  }

  // ---------- Lecturas con cache (puerto AlquilaTuCanchaClient) ----------

  getZones(): Promise<Zone[]> {
    return this.read(ZONES_KEY, () => this.client.getZones());
  }

  getClubs(placeId: string): Promise<Club[]> {
    return this.read(this.clubsKey(placeId), () =>
      this.client.getClubs(placeId),
    );
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.read(this.courtsKey(clubId), () =>
      this.client.getCourts(clubId),
    );
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.read(this.slotsKey(clubId, courtId, date), () =>
      this.client.getAvailableSlots(clubId, courtId, date),
    );
  }

  // ---------- Invalidación (puerto AvailabilityCache) ----------
  // Invalidar = marcar como vencido (no borrar), para seguir sirviendo el valor viejo.

  invalidateCourtSlots(clubId: number, courtId: number): void {
    this.fireAndForget(
      this.store.markStaleByPrefix(`${SLOTS_PREFIX}:${clubId}:${courtId}:`),
    );
  }

  invalidateCourts(clubId: number): void {
    this.fireAndForget(this.store.markStale(this.courtsKey(clubId)));
  }

  invalidateClubs(): void {
    // El evento no trae el placeId: invalidamos todos los listados de clubs.
    this.fireAndForget(this.store.markStaleByPrefix(`${CLUBS_PREFIX}:`));
  }

  invalidateClubSlots(clubId: number): void {
    this.fireAndForget(
      this.store.markStaleByPrefix(`${SLOTS_PREFIX}:${clubId}:`),
    );
  }

  // ---------- Helpers de claves ----------

  private clubsKey(placeId: string): string {
    return `${CLUBS_PREFIX}:${placeId}`;
  }

  private courtsKey(clubId: number): string {
    return `${COURTS_PREFIX}:${clubId}`;
  }

  private slotsKey(clubId: number, courtId: number, date: Date): string {
    const day = moment(date).format('YYYY-MM-DD');
    return `${SLOTS_PREFIX}:${clubId}:${courtId}:${day}`;
  }

  // ---------- Núcleo del cache ----------

  // Devuelve lo cacheado al instante; si venció refresca por detrás; si no hay nada, va al mock.
  private async read<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const cached = await this.store.get(key);
    if (cached) {
      if (cached.expiresAt <= Date.now()) {
        this.refreshInBackground(key, fetcher);
      }
      return cached.value as T;
    }
    return this.fetchAndStore(key, fetcher);
  }

  // Refresca en segundo plano, sin duplicar.
  private refreshInBackground<T>(key: string, fetcher: () => Promise<T>): void {
    if (this.refreshing.has(key)) {
      return;
    }
    this.refreshing.add(key);
    void this.fetchAndStore(key, fetcher)
      .catch(() => undefined)
      .finally(() => this.refreshing.delete(key));
  }

  // Consulta al mock y guarda; si falla y hay un valor previo, lo devuelve.
  private async fetchAndStore<T>(
    key: string,
    fetcher: () => Promise<T>,
  ): Promise<T> {
    try {
      const value = await fetcher();
      await this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
      return value;
    } catch (error) {
      const cached = await this.store.get(key);
      if (cached) {
        this.logger.warn(
          `Mock no disponible para "${key}", se mantiene el valor cacheado.`,
        );
        return cached.value as T;
      }
      throw error;
    }
  }

  // Ejecuta una operación del store sin esperarla (best-effort en la invalidación).
  private fireAndForget(operation: Promise<void>): void {
    void operation.catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Fallo al invalidar el cache: ${message}`);
    });
  }
}

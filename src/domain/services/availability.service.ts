import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { Zone } from '../model/zone';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import { CACHE_PORT, CachePort } from '../ports/cache.port';
import { METRICS_PORT, MetricsPort } from '../ports/metrics.port';

type Priority = 'high' | 'low';

const PLACES_KEY = 'places';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export interface ClubWithAvailability extends Club {
  courts: (Court & { available: Slot[] })[];
}

@Injectable()
export class AvailabilityService {
  private readonly logger = new Logger(AvailabilityService.name);
  private readonly inFlight = new Map<string, Promise<unknown>>();

  private readonly staleTtlMs: number;
  private readonly freshTtlZonesMs: number;
  private readonly freshTtlClubsMs: number;
  private readonly freshTtlCourtsMs: number;
  private readonly freshTtlSlotsMs: number;

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private readonly client: AlquilaTuCanchaClient,
    @Inject(CACHE_PORT)
    private readonly cache: CachePort,
    @Inject(METRICS_PORT)
    private readonly metrics: MetricsPort,
    config: ConfigService,
  ) {
    this.staleTtlMs = parseInt(
      config.get('STALE_TTL_MS', `${2 * DAY_MS}`),
      10,
    );
    this.freshTtlZonesMs = parseInt(
      config.get('FRESH_TTL_ZONES_MS', `${1 * DAY_MS}`),
      10,
    );
    this.freshTtlClubsMs = parseInt(
      config.get('FRESH_TTL_CLUBS_MS', `${10 * MINUTE_MS}`),
      10,
    );
    this.freshTtlCourtsMs = parseInt(
      config.get('FRESH_TTL_COURTS_MS', `${10 * MINUTE_MS}`),
      10,
    );
    this.freshTtlSlotsMs = parseInt(
      config.get('FRESH_TTL_SLOTS_MS', `${5 * MINUTE_MS}`),
      10,
    );
  }

   getZones(priority: Priority = 'high'): Promise<Zone[]> {
    return this.readThrough<Zone[]>(
      'zones',
      this.freshTtlZonesMs,
      async (p) => {
        const zones = await this.client.getZones({ priority: p });
        await this.rememberPlaces(zones.map((zone) => zone.placeid));
        return zones;
      },
      [],
      priority,
    );
  }

  getClubs(placeId: string, priority: Priority = 'high'): Promise<Club[]> {
    return this.readThrough<Club[]>(
      `clubs:${placeId}`,
      this.freshTtlClubsMs,
      async (p) => {
        const clubs = await this.client.getClubs(placeId, { priority: p });
        await this.rememberPlaces([placeId]);
        await Promise.all(
          clubs.map((club) =>
            this.cache.set(`club-place:${club.id}`, placeId, this.staleTtlMs),
          ),
        );
        return clubs;
      },
      [],
      priority,
    );
  }

  getCourts(clubId: number, priority: Priority = 'high'): Promise<Court[]> {
    return this.readThrough<Court[]>(
      `courts:${clubId}`,
      this.freshTtlCourtsMs,
      (p) => this.client.getCourts(clubId, { priority: p }),
      [],
      priority,
    );
  }

  getSlots(
    clubId: number,
    courtId: number,
    date: string,
    priority: Priority = 'high',
  ): Promise<Slot[]> {
    return this.readThrough<Slot[]>(
      `slots:${clubId}:${courtId}:${date}`,
      this.freshTtlSlotsMs,
      (p) =>
        this.client.getAvailableSlots(clubId, courtId, moment(date).toDate(), {
          priority: p,
        }),
      [],
      priority,
    );
  }

  async getKnownPlaces(): Promise<string[]> {
    return (await this.cache.get<string[]>(PLACES_KEY)) ?? [];
  }


  async getAvailability(
    placeId: string,
    date: Date,
  ): Promise<ClubWithAvailability[]> {
    const formattedDate = moment(date).format('YYYY-MM-DD');
    const clubs = await this.getClubs(placeId);

    return Promise.all(
      clubs.map(async (club) => {
        const courts = await this.getCourts(club.id);
        const courtsWithAvailability = await Promise.all(
          courts.map(async (court) => ({
            ...court,
            available: await this.getSlots(club.id, court.id, formattedDate),
          })),
        );
        return { ...club, courts: courtsWithAvailability };
      }),
    );
  }

  
  async onSlotBooked(
    clubId: number,
    courtId: number,
    slot: Slot,
  ): Promise<void> {
    const keys = await this.cache.keys(`slots:${clubId}:${courtId}:`);
    for (const key of keys) {
      const slots = await this.cache.get<Slot[]>(key);
      if (!slots) {
        continue;
      }
      const next = slots.filter((s) => !this.sameSlot(s, slot));
      if (next.length !== slots.length) {
        await this.cache.set(key, next, this.staleTtlMs);
      }
    }
  }


  async onSlotCancelled(
    clubId: number,
    courtId: number,
    slot: Slot,
  ): Promise<void> {
    const keys = await this.cache.keys(`slots:${clubId}:${courtId}:`);
    for (const key of keys) {
      const slots = await this.cache.get<Slot[]>(key);
      if (!slots || slots.some((s) => this.sameSlot(s, slot))) {
        continue;
      }
      const date = key.split(':')[3];
      const restored: Slot = {
        price: slot.price,
        duration: slot.duration,
        datetime: `${date} ${slot.start}`,
        start: slot.start,
        end: slot.end,
        _priority: slot._priority,
      };
      const next = [...slots, restored].sort(
        (a, b) => a.start.localeCompare(b.start) || a.duration - b.duration,
      );
      await this.cache.set(key, next, this.staleTtlMs);
    }
    await this.markStale(keys);
  }

  async onCourtUpdated(clubId: number): Promise<void> {
    await this.markStale([`courts:${clubId}`]);
  }

  async onClubUpdated(clubId: number, fields: string[]): Promise<void> {
    const placeId = await this.cache.get<string>(`club-place:${clubId}`);
    const places = placeId ? [placeId] : await this.getKnownPlaces();
    const placeKeys = places.map((p) => `clubs:${p}`)

    await this.markStale(placeKeys);

    if (fields.includes('openhours')) {
      const slotKeys = await this.cache.keys(`slots:${clubId}:`);
      await this.markStale(slotKeys);
    }
  }


  private async rememberPlaces(placeIds: string[]): Promise<void> {
    const known = await this.getKnownPlaces();
    const merged = Array.from(new Set([...known, ...placeIds]));
    if (merged.length !== known.length) {
      await this.cache.set(PLACES_KEY, merged, this.staleTtlMs);
    }
  }


  private sameSlot(a: Slot, b: Slot): boolean {
    return a.start === b.start && a.end === b.end && a.duration === b.duration;
  }

  private async markStale(keys: string[]): Promise<void> {
    if (keys.length) {
      const staleKeys = keys.map((key) => `fresh:${key}`);
      
      await this.cache.del(...staleKeys);
    }
  }

  private async readThrough<T>(
    key: string,
    freshTtlMs: number,
    fetcher: (priority: Priority) => Promise<T>,
    fallback: T,
    priority: Priority,
  ): Promise<T> {
    const resource = key.split(':')[0];
    const [cached, fresh] = await Promise.all([
      this.cache.get<T>(key),
      this.cache.get<boolean>(`fresh:${key}`),
    ]);

    if (cached !== undefined) {
      this.metrics.recordCacheLookup(resource, fresh ? 'fresh' : 'stale');
      if (!fresh) {
        this.fetchAndStore(key, freshTtlMs, fetcher, 'low')
        .catch(error => this.logger.debug(`Background refresh for ${key} failed: ${(error as Error).message}`));
      }

      return cached;
    }

    this.metrics.recordCacheLookup(resource, 'miss');
    try {
      return await this.fetchAndStore(key, freshTtlMs, fetcher, priority);
    } catch (error) {
      this.logger.warn(
        `Fetch for ${key} failed, serving empty fallback: ${
          (error as Error).message
        }`,
      );
      return fallback;
    }
  }  

  private fetchAndStore<T>(
    key: string,
    freshTtlMs: number,
    fetcher: (priority: Priority) => Promise<T>,
    priority: Priority,
  ): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const promise = (async () => {
      const value = await fetcher(priority);

      await this.cache.set(key, value, this.staleTtlMs);
      await this.cache.set(`fresh:${key}`, true, freshTtlMs);

      return value;
    })()
    .finally(() => this.inFlight.delete(key));

    this.inFlight.set(key, promise);

    return promise;
  }
}

import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import {
  AlquilaTuCanchaClient,
  UPSTREAM_ALQUILA_TU_CANCHA_CLIENT,
} from '../../domain/ports/aquila-tu-cancha.client';
import { AvailabilityCacheInvalidator } from '../../domain/ports/availability-cache-invalidator';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  invalidated: boolean;
  retryAfter: number;
}

/**
 * Read-through cache with single-flight request coalescing and stale-on-error.
 * TTL expiry uses stale-while-revalidate; domain-event invalidation performs a
 * blocking refresh on the next read so event-driven changes are observable.
 */
@Injectable()
export class CachedAlquilaTuCanchaClient
  implements
    AlquilaTuCanchaClient,
    AvailabilityCacheInvalidator,
    OnModuleDestroy
{
  private readonly logger = new Logger(CachedAlquilaTuCanchaClient.name);
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly ttlMs: number;
  private readonly failureRetryMs: number;
  private readonly redisStaleTtlSeconds: number;
  private readonly redisKeyPrefix: string;
  private readonly maxEntries: number;
  private readonly redis?: Redis;

  constructor(
    @Inject(UPSTREAM_ALQUILA_TU_CANCHA_CLIENT)
    private readonly upstream: AlquilaTuCanchaClient,
    config: ConfigService,
  ) {
    this.ttlMs =
      this.positiveInteger(config.get('CACHE_TTL_SECONDS'), 300) * 1000;
    this.failureRetryMs =
      this.positiveInteger(config.get('CACHE_FAILURE_RETRY_SECONDS'), 5) * 1000;
    this.maxEntries = this.positiveInteger(
      config.get('CACHE_MAX_ENTRIES'),
      1000,
    );
    this.redisStaleTtlSeconds = this.positiveInteger(
      config.get('CACHE_STALE_TTL_SECONDS'),
      86400,
    );
    this.redisKeyPrefix = String(config.get('CACHE_KEY_PREFIX') || 'atc');

    const redisUrl = config.get<string>('REDIS_URL');
    if (redisUrl) {
      this.redis = new Redis(redisUrl, {
        enableOfflineQueue: false,
        lazyConnect: true,
        maxRetriesPerRequest: 1,
      });
      this.redis.on('error', (error) =>
        this.logger.warn(`Redis cache unavailable: ${error.message}`),
      );
      void this.redis
        .connect()
        .catch((error) =>
          this.logger.warn(`Redis cache connection failed: ${error.message}`),
        );
    }
  }

  onModuleDestroy(): void {
    this.redis?.disconnect();
  }

  getClubs(placeId: string): Promise<Club[]> {
    return this.readThrough(`clubs:${placeId}`, () =>
      this.upstream.getClubs(placeId),
    );
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.readThrough(`courts:${clubId}`, () =>
      this.upstream.getCourts(clubId),
    );
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const dateKey = moment(date).format('YYYY-MM-DD');
    return this.readThrough(this.slotKey(clubId, courtId, dateKey), () =>
      this.upstream.getAvailableSlots(clubId, courtId, date),
    );
  }

  invalidateClub(clubId: number, includingAvailability: boolean): void {
    const markEntry = (key: string, entry: CacheEntry<unknown>) => {
      if (
        key.startsWith('clubs:') &&
        (entry.value as Club[]).some((club) => club.id === clubId)
      ) {
        entry.invalidated = true;
        entry.retryAfter = 0;
      }
      if (includingAvailability && key.startsWith(`slots:${clubId}:`)) {
        entry.invalidated = true;
        entry.retryAfter = 0;
      }
    };

    this.markLocalEntries(markEntry);
    void this.markRedisEntries(markEntry);
  }

  invalidateCourt(clubId: number, courtId: number): void {
    const key = `courts:${clubId}`;
    const markEntry = (entry: CacheEntry<unknown>) => {
      if ((entry.value as Court[]).some((court) => court.id === courtId)) {
        entry.invalidated = true;
        entry.retryAfter = 0;
      }
    };

    const localEntry = this.entries.get(key);
    if (localEntry) {
      markEntry(localEntry);
    }
    void this.updateRedisEntry(key, markEntry);
  }

  removeBookedSlot(clubId: number, courtId: number, slot: Slot): void {
    this.patchSlotEntry(clubId, courtId, slot, (slots) =>
      slots.filter((cachedSlot) => !this.sameSlot(cachedSlot, slot)),
    );
  }

  restoreCancelledSlot(clubId: number, courtId: number, slot: Slot): void {
    this.patchSlotEntry(clubId, courtId, slot, (slots) => {
      if (slots.some((cachedSlot) => this.sameSlot(cachedSlot, slot))) {
        return slots;
      }
      return [...slots, slot].sort((left, right) =>
        left.datetime.localeCompare(right.datetime),
      );
    });
  }

  private async readThrough<T>(
    key: string,
    loader: () => Promise<T>,
  ): Promise<T> {
    const entry = await this.getEntry<T>(key);
    const now = Date.now();

    if (entry) {
      this.touch(key, entry);
      if (!entry.invalidated && entry.expiresAt > now) {
        return entry.value;
      }

      if (entry.retryAfter > now) {
        return entry.value;
      }

      if (!entry.invalidated) {
        void this.refresh(key, loader).catch((error) =>
          this.logStaleFallback(key, error),
        );
        return entry.value;
      }

      try {
        return await this.refresh(key, loader);
      } catch (error) {
        this.logStaleFallback(key, error);
        return entry.value;
      }
    }

    return this.refresh(key, loader);
  }

  private refresh<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const pending = this.inFlight.get(key) as Promise<T> | undefined;
    if (pending) {
      return pending;
    }

    const request = loader()
      .then((value) => {
        void this.setEntry(key, {
          value,
          expiresAt: Date.now() + this.ttlMs,
          invalidated: false,
          retryAfter: 0,
        });
        return value;
      })
      .catch((error) => {
        const stale = this.entries.get(key);
        if (stale) {
          stale.retryAfter = Date.now() + this.failureRetryMs;
        }
        throw error;
      })
      .finally(() => this.inFlight.delete(key));

    this.inFlight.set(key, request);
    return request;
  }

  private patchSlotEntry(
    clubId: number,
    courtId: number,
    slot: Slot,
    patch: (slots: Slot[]) => Slot[],
  ): void {
    const date = slot.datetime.slice(0, 10);
    const key = this.slotKey(clubId, courtId, date);
    const entry = this.entries.get(key) as CacheEntry<Slot[]> | undefined;
    if (entry) {
      entry.value = patch(entry.value);
    }
    void this.patchRedisSlotEntry(key, patch);
  }

  private sameSlot(left: Slot, right: Slot): boolean {
    return left.datetime === right.datetime && left.duration === right.duration;
  }

  private slotKey(clubId: number, courtId: number, date: string): string {
    return `slots:${clubId}:${courtId}:${date}`;
  }

  private async getEntry<T>(key: string): Promise<CacheEntry<T> | undefined> {
    if (this.redis) {
      const redisEntry = await this.getRedisEntry<T>(key);
      if (redisEntry) {
        return redisEntry;
      }
    }

    const localEntry = this.entries.get(key) as CacheEntry<T> | undefined;
    if (localEntry) {
      this.touch(key, localEntry);
    }
    return localEntry;
  }

  private async setEntry<T>(key: string, entry: CacheEntry<T>): Promise<void> {
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value as string;
      this.entries.delete(oldestKey);
    }

    if (!this.redis) {
      return;
    }

    try {
      await this.redis.set(
        this.redisKey(key),
        JSON.stringify(entry),
        'EX',
        this.redisStaleTtlSeconds,
      );
    } catch (error) {
      this.logRedisFallback('set', error);
    }
  }

  private touch<T>(key: string, entry: CacheEntry<T>): void {
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  private logStaleFallback(key: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Serving stale cache entry ${key}: ${message}`);
  }

  private async getRedisEntry<T>(
    key: string,
  ): Promise<CacheEntry<T> | undefined> {
    if (!this.redis) {
      return undefined;
    }

    try {
      const raw = await this.redis.get(this.redisKey(key));
      return raw ? (JSON.parse(raw) as CacheEntry<T>) : undefined;
    } catch (error) {
      this.logRedisFallback('get', error);
      return undefined;
    }
  }

  private async updateRedisEntry<T>(
    key: string,
    update: (entry: CacheEntry<T>) => void,
  ): Promise<void> {
    const entry = await this.getRedisEntry<T>(key);
    if (!entry) {
      return;
    }
    update(entry);
    await this.setEntry(key, entry);
  }

  private markLocalEntries(
    update: (key: string, entry: CacheEntry<unknown>) => void,
  ): void {
    for (const [key, entry] of this.entries) {
      update(key, entry);
    }
  }

  private async markRedisEntries(
    update: (key: string, entry: CacheEntry<unknown>) => void,
  ): Promise<void> {
    if (!this.redis) {
      return;
    }

    try {
      const keys = await this.redis.keys(`${this.redisKeyPrefix}:entry:*`);
      await Promise.all(
        keys.map(async (redisKey) => {
          const key = redisKey.replace(`${this.redisKeyPrefix}:entry:`, '');
          const raw = await this.redis.get(redisKey);
          if (!raw) {
            return;
          }
          const entry = JSON.parse(raw) as CacheEntry<unknown>;
          update(key, entry);
          await this.redis.set(
            redisKey,
            JSON.stringify(entry),
            'EX',
            this.redisStaleTtlSeconds,
          );
        }),
      );
    } catch (error) {
      this.logRedisFallback('invalidate', error);
    }
  }

  private async patchRedisSlotEntry(
    key: string,
    patch: (slots: Slot[]) => Slot[],
  ): Promise<void> {
    await this.updateRedisEntry<Slot[]>(key, (entry) => {
      entry.value = patch(entry.value);
    });
  }

  private redisKey(key: string): string {
    return `${this.redisKeyPrefix}:entry:${key}`;
  }

  private logRedisFallback(operation: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Redis cache ${operation} failed: ${message}`);
  }

  private positiveInteger(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }
}

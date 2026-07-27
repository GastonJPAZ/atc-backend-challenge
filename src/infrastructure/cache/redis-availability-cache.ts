import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import {
  AvailabilityCache,
  CacheEntry,
} from '../../domain/ports/availability-cache.port';

const SLOTS_TTL_SECONDS = 8 * 24 * 60 * 60;

@Injectable()
export class RedisAvailabilityCache
  implements AvailabilityCache, OnModuleDestroy
{
  private readonly logger = new Logger(RedisAvailabilityCache.name);

  constructor(private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }

  async getClubs(placeId: string): Promise<CacheEntry<Club[]> | undefined> {
    return this.read(`clubs:${placeId}`);
  }

  async saveClubs(placeId: string, clubs: Club[]): Promise<void> {
    await this.write(`clubs:${placeId}`, () => {
      const pipeline = this.redis.pipeline();
      pipeline.set(`clubs:${placeId}`, this.serialize(clubs));
      clubs.forEach((club) => pipeline.set(`club-place:${club.id}`, placeId));
      return pipeline.exec();
    });
  }

  async getClub(clubId: number): Promise<CacheEntry<Club> | undefined> {
    const entry = await this.entryContaining(clubId);
    if (!entry) {
      return undefined;
    }
    const club = entry.value.find((c) => c.id === clubId);
    return club && { value: club, storedAt: entry.storedAt };
  }

  async updateClub(club: Club): Promise<void> {
    const placeId = await this.redis.get(`club-place:${club.id}`);
    if (!placeId) {
      return;
    }
    const entry = await this.read<Club[]>(`clubs:${placeId}`);
    if (!entry) {
      return;
    }
    const clubs = entry.value.map((c) => (c.id === club.id ? club : c));
    await this.write(`clubs:${placeId}`, () =>
      this.redis.set(`clubs:${placeId}`, this.serialize(clubs, entry.storedAt)),
    );
  }

  async getCourts(clubId: number): Promise<CacheEntry<Court[]> | undefined> {
    return this.read(`courts:${clubId}`);
  }

  async saveCourts(clubId: number, courts: Court[]): Promise<void> {
    await this.write(`courts:${clubId}`, () =>
      this.redis.set(`courts:${clubId}`, this.serialize(courts)),
    );
  }

  async getSlots(
    clubId: number,
    courtId: number,
    date: string,
  ): Promise<CacheEntry<Slot[]> | undefined> {
    return this.read(`slots:${clubId}:${courtId}:${date}`);
  }

  async saveSlots(
    clubId: number,
    courtId: number,
    date: string,
    slots: Slot[],
  ): Promise<void> {
    await this.write(`slots:${clubId}:${courtId}:${date}`, () =>
      this.redis
        .pipeline()
        .set(
          `slots:${clubId}:${courtId}:${date}`,
          this.serialize(slots),
          'EX',
          SLOTS_TTL_SECONDS,
        )
        .sadd(`slot-dates:${clubId}:${courtId}`, date)
        .expire(`slot-dates:${clubId}:${courtId}`, SLOTS_TTL_SECONDS)
        .exec(),
    );
  }

  async getCachedSlotDates(clubId: number, courtId: number): Promise<string[]> {
    try {
      return await this.redis.smembers(`slot-dates:${clubId}:${courtId}`);
    } catch (error) {
      this.logger.warn(`Failed to read cached slot dates: ${error}`);
      return [];
    }
  }

  private async entryContaining(
    clubId: number,
  ): Promise<CacheEntry<Club[]> | undefined> {
    const placeId = await this.redis.get(`club-place:${clubId}`);
    return placeId ? this.read(`clubs:${placeId}`) : undefined;
  }

  private serialize<T>(value: T, storedAt = Date.now()): string {
    return JSON.stringify({ value, storedAt });
  }

  private async write(
    key: string,
    apply: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await apply();
    } catch (error) {
      this.logger.warn(`Failed to write cache key ${key}: ${error}`);
    }
  }

  private async read<T>(key: string): Promise<CacheEntry<T> | undefined> {
    try {
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as CacheEntry<T>) : undefined;
    } catch (error) {
      this.logger.warn(`Failed to read cache key ${key}: ${error}`);
      return undefined;
    }
  }
}

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AvailabilityCache } from '../../domain/ports/availability-cache';
import { MetricsService } from '../metrics/metrics.service';

@Injectable()
export class RedisAvailabilityCache
  implements AvailabilityCache, OnModuleDestroy
{
  private readonly logger = new Logger(RedisAvailabilityCache.name);
  private readonly redis: Redis;
  private readonly staleTtl = 7 * 24 * 60 * 60;

  constructor(config: ConfigService, private readonly metrics: MetricsService) {
    const redisUrl = config.get<string>('REDIS_URL', 'redis://localhost:6379');
    this.logger.log(`Initializing Redis availability cache at ${redisUrl}`);
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
    this.redis.on('ready', () =>
      this.logger.log('Redis availability cache connection ready'),
    );
    this.redis.on('error', (error) =>
      this.logger.error(`Redis availability cache error: ${error.message}`),
    );
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  getClubs(placeId: string): Promise<Club[] | null> {
    return this.getFreshJson<Club[]>(this.clubsKey(placeId));
  }

  getStaleClubs(placeId: string): Promise<Club[] | null> {
    return this.getStaleJson<Club[]>(this.staleKey(this.clubsKey(placeId)));
  }

  async setClubs(placeId: string, clubs: Club[], ttl = 3600): Promise<void> {
    await this.setJson(this.clubsKey(placeId), clubs, ttl);
  }

  getCourts(clubId: number): Promise<Court[] | null> {
    return this.getFreshJson<Court[]>(this.courtsKey(clubId));
  }

  getStaleCourts(clubId: number): Promise<Court[] | null> {
    return this.getStaleJson<Court[]>(this.staleKey(this.courtsKey(clubId)));
  }

  async setCourts(clubId: number, courts: Court[], ttl = 1800): Promise<void> {
    const pipeline = this.redis.pipeline();
    const value = JSON.stringify(courts);
    pipeline.set(this.courtsKey(clubId), value, 'EX', this.withJitter(ttl));
    pipeline.set(
      this.staleKey(this.courtsKey(clubId)),
      value,
      'EX',
      this.staleTtl,
    );
    if (courts.length) {
      pipeline.sadd(
        this.clubCourtsKey(clubId),
        ...courts.map((court) => String(court.id)),
      );
      pipeline.expire(this.clubCourtsKey(clubId), this.staleTtl);
    }
    await pipeline.exec();
  }

  getSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[] | null> {
    return this.getFreshJson<Slot[]>(this.slotsKey(clubId, courtId, date));
  }

  getStaleSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[] | null> {
    return this.getStaleJson<Slot[]>(
      this.staleKey(this.slotsKey(clubId, courtId, date)),
    );
  }

  async setSlots(
    clubId: number,
    courtId: number,
    date: Date,
    slots: Slot[],
    ttl = 300,
  ): Promise<void> {
    const key = this.slotsKey(clubId, courtId, date);
    const pipeline = this.redis.pipeline();
    const value = JSON.stringify(slots);
    pipeline.set(key, value, 'EX', this.withJitter(ttl));
    pipeline.set(this.staleKey(key), value, 'EX', this.staleTtl);
    pipeline.sadd(this.clubCourtsKey(clubId), String(courtId));
    pipeline.expire(this.clubCourtsKey(clubId), this.staleTtl);
    await pipeline.exec();
  }

  async invalidateSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<void> {
    await this.redis.del(this.slotsKey(clubId, courtId, date));
  }

  async invalidateCourts(clubId: number): Promise<void> {
    await this.redis.del(this.courtsKey(clubId));
  }

  async setClubPlace(clubId: number, placeId: string): Promise<void> {
    await this.redis.set(this.clubPlaceKey(clubId), placeId);
  }

  getClubPlace(clubId: number): Promise<string | null> {
    return this.redis.get(this.clubPlaceKey(clubId));
  }

  getClubCourtKeys(clubId: number): Promise<string[]> {
    return this.redis.smembers(this.clubCourtsKey(clubId));
  }

  private async getJson<T>(key: string): Promise<T | null> {
    const value = await this.redis.get(key);
    return value === null ? null : (JSON.parse(value) as T);
  }

  private async getFreshJson<T>(key: string): Promise<T | null> {
    const value = await this.getJson<T>(key);
    if (value === null) this.metrics.recordCacheMiss(key);
    else this.metrics.recordCacheHit(key);
    return value;
  }

  private async getStaleJson<T>(key: string): Promise<T | null> {
    const value = await this.getJson<T>(key);
    if (value !== null) this.metrics.recordStaleServed(key);
    return value;
  }

  private async setJson(
    key: string,
    value: unknown,
    ttl: number,
  ): Promise<void> {
    const serialized = JSON.stringify(value);
    const pipeline = this.redis.pipeline();
    pipeline.set(key, serialized, 'EX', this.withJitter(ttl));
    pipeline.set(this.staleKey(key), serialized, 'EX', this.staleTtl);
    await pipeline.exec();
  }

  private withJitter(ttl: number): number {
    return Math.max(1, Math.round(ttl * (0.9 + Math.random() * 0.2)));
  }

  private clubsKey(placeId: string): string {
    return `clubs:${placeId}`;
  }
  private courtsKey(clubId: number): string {
    return `courts:${clubId}`;
  }
  private slotsKey(clubId: number, courtId: number, date: Date): string {
    return `slots:${clubId}:${courtId}:${moment(date).format('YYYY-MM-DD')}`;
  }
  private clubPlaceKey(clubId: number): string {
    return `club-place:${clubId}`;
  }
  private clubCourtsKey(clubId: number): string {
    return `club-courts:${clubId}`;
  }
  private staleKey(key: string): string {
    return `${key}:stale`;
  }
}

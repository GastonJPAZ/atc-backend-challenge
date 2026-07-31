import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { CacheEntry, CachePort } from '../../domain/ports/cache.port';

const HARD_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const SCAN_COUNT = 100;

@Injectable()
export class RedisCacheService implements CachePort, OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private readonly redis: Redis;

  constructor(config: ConfigService) {
    const url = config.get<string>('REDIS_URL', 'redis://localhost:6379');
    this.redis = new Redis(url, { lazyConnect: true });
    this.redis.connect().catch((err) => {
      this.logger.warn(`Redis connection failed: ${err.message}`);
    });
  }

  async onModuleDestroy() {
    try {
      await this.redis.quit();
    } catch {
      // ignore
    }
  }

  async get<T>(key: string): Promise<CacheEntry<T> | null> {
    try {
      const raw = await this.redis.get(key);
      if (raw === null) {
        return null;
      }
      const parsed = JSON.parse(raw);
      return {
        value: parsed.value as T,
        fresh: Date.now() < parsed.freshUntil,
      };
    } catch (err) {
      this.logger.warn(
        `Cache get failed for key ${key}: ${(err as Error).message}`,
      );
      return null;
    }
  }

  async set<T>(key: string, value: T, freshForSeconds: number): Promise<void> {
    try {
      const payload = JSON.stringify({
        value,
        freshUntil: Date.now() + freshForSeconds * 1000,
      });
      await this.redis.set(key, payload, 'EX', HARD_TTL_SECONDS);
    } catch (err) {
      this.logger.warn(
        `Cache set failed for key ${key}: ${(err as Error).message}`,
      );
    }
  }

  async delete(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.redis.del(...keys);
    } catch (err) {
      this.logger.warn(
        `Cache delete failed for keys ${keys.join(',')}: ${
          (err as Error).message
        }`,
      );
    }
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.redis.scan(
          cursor,
          'MATCH',
          `${prefix}*`,
          'COUNT',
          SCAN_COUNT,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.redis.del(...keys);
        }
      } while (cursor !== '0');
    } catch (err) {
      this.logger.warn(
        `Cache deleteByPrefix failed for prefix ${prefix}: ${
          (err as Error).message
        }`,
      );
    }
  }
}

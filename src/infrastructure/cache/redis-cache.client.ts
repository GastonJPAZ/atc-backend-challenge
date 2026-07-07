import { Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

import { CachePort } from '../../domain/ports/cache.port';

export class RedisCacheClient implements CachePort, OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheClient.name);
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
      lazyConnect: false,
    });
    this.redis.on('error', (err) =>
      this.logger.warn(`Redis error: ${err.message}`),
    );
  }

  async get<T>(key: string): Promise<T | undefined> {
    try {
      const raw = await this.redis.get(key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    } catch (error) {
      this.logger.warn(`GET ${key} failed: ${(error as Error).message}`);
      return undefined;
    }
  }

  async set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
    try {
      const raw = JSON.stringify(value);
      if (ttlMs !== undefined) {
        await this.redis.set(key, raw, 'PX', ttlMs);
      } else {
        await this.redis.set(key, raw);
      }
    } catch (error) {
      this.logger.warn(`SET ${key} failed: ${(error as Error).message}`);
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!keys.length) {
      return;
    }
    try {
      await this.redis.del(...keys);
    } catch (error) {
      this.logger.warn(`DEL failed: ${(error as Error).message}`);
    }
  }

  async keys(prefix: string): Promise<string[]> {
    try {
      const found: string[] = [];
      let cursor = '0';
      do {
        const [next, batch] = await this.redis.scan(
          cursor,
          'MATCH',
          `${prefix}*`,
          'COUNT',
          100,
        );
        cursor = next;
        found.push(...batch);
      } while (cursor !== '0');
      return found;
    } catch (error) {
      this.logger.warn(`SCAN ${prefix}* failed: ${(error as Error).message}`);
      return [];
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }
}

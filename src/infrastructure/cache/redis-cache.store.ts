import { Logger, OnModuleDestroy } from '@nestjs/common';

import { CacheEntry, CacheStore, EXPIRED } from './cache-store';

// Subconjunto de la API de ioredis que usa el store (facilita los tests).
export interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  scanStream(options: {
    match: string;
    count?: number;
  }): AsyncIterable<string[]>;
  quit(): Promise<unknown>;
}

// Almacenamiento del cache en Redis (cada entrada como JSON).
export class RedisCacheStore implements CacheStore, OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheStore.name);

  constructor(private readonly redis: RedisLike) {}

  async get(key: string): Promise<CacheEntry | undefined> {
    const raw = await this.redis.get(key);
    return raw ? (JSON.parse(raw) as CacheEntry) : undefined;
  }

  async set(key: string, entry: CacheEntry): Promise<void> {
    await this.redis.set(key, JSON.stringify(entry));
  }

  async markStale(key: string): Promise<void> {
    const entry = await this.get(key);
    if (entry) {
      entry.expiresAt = EXPIRED;
      await this.set(key, entry);
    }
  }

  async markStaleByPrefix(prefix: string): Promise<void> {
    // SCAN en vez de KEYS para no bloquear a Redis.
    const stream = this.redis.scanStream({ match: `${prefix}*`, count: 100 });
    for await (const keys of stream) {
      for (const key of keys) {
        await this.markStale(key);
      }
    }
  }

  // Cierra la conexión a Redis al apagar la app.
  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}

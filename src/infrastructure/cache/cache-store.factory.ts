import { ConfigService } from '@nestjs/config';
import Redis = require('ioredis');

import { CacheStore } from './cache-store';
import { InMemoryCacheStore } from './in-memory-cache.store';
import { LayeredCacheStore } from './layered-cache.store';
import { RedisCacheStore } from './redis-cache.store';

// Valor de CACHE_STORE que activa Redis.
const REDIS_BACKEND = 'redis';

// Crea el store según CACHE_STORE: "redis" (memoria + Redis) o memoria por defecto.
export function createCacheStore(config: ConfigService): CacheStore {
  const backend = config.get<string>('CACHE_STORE', 'memory').toLowerCase();
  if (backend === REDIS_BACKEND) {
    const url = config.get<string>('REDIS_URL', 'redis://localhost:6379');
    const redis = new Redis(url, {
      // Fallar rápido si Redis está caído, para caer al L1 (memoria) al instante.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    });
    const l1 = new InMemoryCacheStore();
    const l2 = new RedisCacheStore(redis);
    return new LayeredCacheStore(l1, l2);
  }
  return new InMemoryCacheStore();
}

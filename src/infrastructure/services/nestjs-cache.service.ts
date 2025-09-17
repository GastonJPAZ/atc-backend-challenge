import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import { Cache } from 'cache-manager';
import { ICacheService } from 'src/domain/ports/cache.interface';

@Injectable()
export class NestJsCacheService implements ICacheService {
  constructor(@Inject(CACHE_MANAGER) private cacheManager: Cache) {}

  async get<T>(key: string): Promise<T | null> {
    const value = await this.cacheManager.get<T>(key);
    return value || null;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    await this.cacheManager.set(key, value, ttlSeconds ? ttlSeconds * 1000 : 0);
  }

  async invalidate(key: string): Promise<void> {
    await this.cacheManager.del(key);
  }
}

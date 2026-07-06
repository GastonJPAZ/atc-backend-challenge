import { Injectable } from '@nestjs/common';

import { CacheEntry, CacheStore, EXPIRED } from './cache-store';

// Almacenamiento del cache en memoria (un Map). Backend por defecto.
@Injectable()
export class InMemoryCacheStore implements CacheStore {
  private readonly cache = new Map<string, CacheEntry>();

  async get(key: string): Promise<CacheEntry | undefined> {
    return this.cache.get(key);
  }

  async set(key: string, entry: CacheEntry): Promise<void> {
    this.cache.set(key, entry);
  }

  async markStale(key: string): Promise<void> {
    const entry = this.cache.get(key);
    if (entry) {
      entry.expiresAt = EXPIRED;
    }
  }

  async markStaleByPrefix(prefix: string): Promise<void> {
    for (const [key, entry] of this.cache) {
      if (key.startsWith(prefix)) {
        entry.expiresAt = EXPIRED;
      }
    }
  }
}

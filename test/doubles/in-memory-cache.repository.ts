import { CacheRepository } from '../../src/infrastructure/cache/cache.repository';
import { STALE_PREFIX } from '../../src/infrastructure/cache/cache-keys';

/** Reemplaza a Redis en los tests e2e, para que corran sin infraestructura. */
export class InMemoryCacheRepository implements CacheRepository {
  private store = new Map<string, string>();

  async get<T>(key: string): Promise<T | undefined> {
    const raw = this.store.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, JSON.stringify(value));
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async delByPattern(pattern: string): Promise<void> {
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    for (const key of [...this.store.keys()]) {
      if (regex.test(key)) {
        this.store.delete(key);
      }
    }
  }

  /** Simula que venció el TTL, dejando solo las copias de emergencia. */
  expireFresh(): void {
    for (const key of [...this.store.keys()]) {
      if (!key.startsWith(STALE_PREFIX)) {
        this.store.delete(key);
      }
    }
  }
}

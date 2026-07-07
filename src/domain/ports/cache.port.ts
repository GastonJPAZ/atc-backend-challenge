export const CACHE_PORT = 'CACHE_PORT';

export interface CachePort {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}

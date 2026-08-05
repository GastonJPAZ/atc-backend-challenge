export const CACHE_CLIENT = 'CACHE_CLIENT';

export interface CacheClient {
  get<T>(key: string): Promise<T | null>;
  getStale<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
}

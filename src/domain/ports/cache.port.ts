export const CACHE_PORT = 'CACHE_PORT';

export interface CacheEntry<T> {
  value: T;
  fresh: boolean;
}

export interface CachePort {
  get<T>(key: string): Promise<CacheEntry<T> | null>;
  set<T>(key: string, value: T, freshForSeconds: number): Promise<void>;
  delete(...keys: string[]): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
}

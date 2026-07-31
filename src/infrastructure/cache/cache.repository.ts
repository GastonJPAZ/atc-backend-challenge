export const CACHE_REPOSITORY = 'CACHE_REPOSITORY';

/**
 * Almacenamiento clave/valor para el cache.
 *
 * Ninguna implementación debe propagar errores: si el cache no está
 * disponible, la aplicación tiene que seguir funcionando contra el origen.
 */
export interface CacheRepository {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Borra todas las claves que matcheen el patrón (glob de Redis). */
  delByPattern(pattern: string): Promise<void>;
}

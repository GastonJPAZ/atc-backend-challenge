// Token de inyección para el almacenamiento del cache.
export const CACHE_STORE = 'CACHE_STORE';

// Una entrada del cache: el valor y su instante de vencimiento (epoch ms).
export interface CacheEntry<T = unknown> {
  value: T;
  expiresAt: number;
}

// Almacenamiento del cache (memoria, Redis, ...), desacoplado de la lógica.
export interface CacheStore {
  get(key: string): Promise<CacheEntry | undefined>;
  set(key: string, entry: CacheEntry): Promise<void>;
  // Marca una entrada como vencida sin borrar su valor.
  markStale(key: string): Promise<void>;
  // Marca como vencidas las entradas cuya clave empiece con el prefijo.
  markStaleByPrefix(prefix: string): Promise<void>;
}

// Valor de expiresAt que representa "vencido".
export const EXPIRED = 0;

// Agregado por Iván Bazán: puerto de caché. Vive en `domain/ports/` —junto al puerto del client—
// porque en la Fase 5 los handlers de eventos van a invalidar claves, y si dependieran de
// `ioredis` directo el dominio quedaría atado a un driver concreto y sus unit tests necesitarían
// un Redis levantado. Con el puerto, esos tests usan un store en memoria y corren en milisegundos.

export const CACHE_STORE = 'CACHE_STORE';

export interface CacheStore {
  // Devuelve `null` SOLO cuando la clave no existe. Un `[]` cacheado se devuelve como `[]`:
  // distinguir "no hay nada guardado" de "está guardado que no hay nada" es lo que permite
  // cachear resultados vacíos y dejar de re-preguntar por lo que no existe.
  get<T>(key: string): Promise<T | null>;

  // El TTL es obligatorio en la firma, no opcional. Es la forma de hacer imposible el error de
  // escribir una clave sin vencimiento: los eventos son fire-and-forget y se pierden si nuestra
  // API está caída, así que una clave sin TTL puede quedar stale para siempre.
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;

  del(keys: string[]): Promise<void>;

  // Conjunto para `idx:slot-dates`. Se modela como SET y no como array serializado porque el
  // agregado tiene que ser atómico: dos búsquedas concurrentes de fechas distintas de la misma
  // cancha harían read-modify-write sobre el mismo array y una pisaría a la otra.
  addToSet(key: string, member: string, ttlSeconds: number): Promise<void>;

  membersOf(key: string): Promise<string[]>;
}

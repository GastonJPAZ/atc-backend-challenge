// Agregado por Iván Bazán: puerto de caché. Vive junto al puerto del client porque los handlers de
// eventos invalidan claves: si dependieran de `ioredis` directo, el dominio quedaría atado a un
// driver concreto y sus unit tests necesitarían un Redis levantado.

export const CACHE_STORE = 'CACHE_STORE';

export interface CacheStore {
  // Devuelve `null` SOLO cuando la clave no existe. Distinguir "no hay nada guardado" de "está
  // guardado que no hay nada" es lo que permite cachear resultados vacíos.
  get<T>(key: string): Promise<T | null>;

  // El TTL es obligatorio en la firma, no opcional: hace imposible escribir una clave sin
  // vencimiento, y los eventos son fire-and-forget — si se pierde uno, el TTL es la última red.
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;

  del(keys: string[]): Promise<void>;

  // SET y no array serializado porque el agregado tiene que ser atómico: dos búsquedas concurrentes
  // de fechas distintas harían read-modify-write sobre el mismo array y una pisaría a la otra.
  addToSet(key: string, member: string, ttlSeconds: number): Promise<void>;

  membersOf(key: string): Promise<string[]>;
}

import { CacheStore } from '../../domain/ports/cache.store';

// Agregado por Iván Bazán: implementación en memoria del puerto de caché, para los unit tests del
// decorator (Fase 3) y de los handlers de invalidación (Fase 5). Evita que un test de lógica de
// caché necesite un Redis levantado: los tests de comportamiento corren en milisegundos y quedan
// para Redis sólo los de integración, que verifican el adaptador.
//
// El reloj es inyectable a propósito. Probar expiración de TTL con `sleep()` haría los tests
// lentos y con carreras contra el scheduler; con un reloj falso, "pasaron 61 segundos" es una
// asignación y el test es determinista.

interface Entry {
  value: string;
  expiresAtMs: number;
}

interface SetEntry {
  members: Set<string>;
  expiresAtMs: number;
}

export class InMemoryCacheStore implements CacheStore {
  private readonly entries = new Map<string, Entry>();
  private readonly sets = new Map<string, SetEntry>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async get<T>(key: string): Promise<T | null> {
    const entry = this.entries.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAtMs <= this.now()) {
      this.entries.delete(key);
      return null;
    }
    // Se serializa igual que en Redis para que el store en memoria no sea más permisivo que el
    // real: si un valor no sobrevive un round-trip por JSON (por ejemplo un `Date`), tiene que
    // fallar acá y no recién en integración.
    return JSON.parse(entry.value) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.entries.set(key, {
      value: JSON.stringify(value),
      expiresAtMs: this.now() + ttlSeconds * 1000,
    });
  }

  async del(keys: string[]): Promise<void> {
    keys.forEach((key) => {
      this.entries.delete(key);
      this.sets.delete(key);
    });
  }

  async addToSet(
    key: string,
    member: string,
    ttlSeconds: number,
  ): Promise<void> {
    const existing = this.sets.get(key);
    // El chequeo va inline y no vía una variable booleana: TypeScript no propaga el estrechamiento
    // de `existing` a través de un booleano intermedio, y `existing.members` quedaría posiblemente
    // undefined.
    const members =
      existing && existing.expiresAtMs > this.now()
        ? existing.members
        : new Set<string>();
    members.add(member);
    // Igual que el MULTI de Redis: el TTL se reaplica en cada agregado.
    this.sets.set(key, {
      members,
      expiresAtMs: this.now() + ttlSeconds * 1000,
    });
  }

  async membersOf(key: string): Promise<string[]> {
    const entry = this.sets.get(key);
    if (!entry) {
      return [];
    }
    if (entry.expiresAtMs <= this.now()) {
      this.sets.delete(key);
      return [];
    }
    return Array.from(entry.members);
  }

  // Agregado por Iván Bazán: sólo para aserciones de test — permite verificar qué claves
  // quedaron vivas sin exponer la estructura interna.
  keys(): string[] {
    const now = this.now();
    const live = (expiresAtMs: number) => expiresAtMs > now;
    return [
      ...Array.from(this.entries.entries())
        .filter(([, entry]) => live(entry.expiresAtMs))
        .map(([key]) => key),
      ...Array.from(this.sets.entries())
        .filter(([, entry]) => live(entry.expiresAtMs))
        .map(([key]) => key),
    ];
  }
}

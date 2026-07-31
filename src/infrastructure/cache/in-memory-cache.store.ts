import { CacheStore } from '../../domain/ports/cache.store';

// Agregado por Iván Bazán: implementación en memoria del puerto de caché. Evita que un test de
// lógica de caché necesite un Redis levantado: los de comportamiento corren en milisegundos y para
// Redis quedan sólo los de integración, que verifican el adaptador.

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
    // Serializa igual que Redis para no ser más permisivo que el real: si un valor no sobrevive el
    // round-trip por JSON (un `Date`, por ejemplo), tiene que fallar acá y no en integración.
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
    // Inline y no vía booleano intermedio: TypeScript no propaga el estrechamiento a través de él.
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

  // Sólo para aserciones de test: qué claves quedaron vivas, sin exponer la estructura interna.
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

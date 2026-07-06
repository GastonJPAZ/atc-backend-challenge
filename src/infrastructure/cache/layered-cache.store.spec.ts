import { CacheEntry, CacheStore } from './cache-store';
import { InMemoryCacheStore } from './in-memory-cache.store';
import { LayeredCacheStore } from './layered-cache.store';

// Store de prueba para el L2 que se puede "romper" .
class TogglableStore implements CacheStore {
  failing = false;
  private data = new Map<string, CacheEntry>();

  private check(): void {
    if (this.failing) {
      throw new Error('L2 caído');
    }
  }

  async get(key: string): Promise<CacheEntry | undefined> {
    this.check();
    return this.data.get(key);
  }

  async set(key: string, entry: CacheEntry): Promise<void> {
    this.check();
    this.data.set(key, entry);
  }

  async markStale(key: string): Promise<void> {
    this.check();
    const entry = this.data.get(key);
    if (entry) {
      entry.expiresAt = 0;
    }
  }

  async markStaleByPrefix(prefix: string): Promise<void> {
    this.check();
    for (const [key, entry] of this.data) {
      if (key.startsWith(prefix)) {
        entry.expiresAt = 0;
      }
    }
  }
}

describe('LayeredCacheStore', () => {
  const entry = (value: unknown): CacheEntry => ({
    value,
    expiresAt: 9_999_999_999_999,
  });

  it('escribe en L1 y L2 y luego lee', async () => {
    const l1 = new InMemoryCacheStore();
    const l2 = new TogglableStore();
    const cache = new LayeredCacheStore(l1, l2);

    await cache.set('clubs:p1', entry(['a']));

    expect(await cache.get('clubs:p1')).toEqual(entry(['a']));
    // Está en ambos niveles.
    expect(await l1.get('clubs:p1')).toEqual(entry(['a']));
    expect(await l2.get('clubs:p1')).toEqual(entry(['a']));
  });

  it('si falta en L1, lo trae de L2 y lo copia a L1', async () => {
    const l1 = new InMemoryCacheStore();
    const l2 = new TogglableStore();
    await l2.set('courts:1', entry(['x'])); // solo en L2 (ej. tras reiniciar la instancia)
    const cache = new LayeredCacheStore(l1, l2);

    expect(await cache.get('courts:1')).toEqual(entry(['x']));
    // Quedó copiado en L1 para las próximas lecturas.
    expect(await l1.get('courts:1')).toEqual(entry(['x']));
  });

  it('si el L2 (Redis) se cae, sigue leyendo de L1', async () => {
    const l1 = new InMemoryCacheStore();
    const l2 = new TogglableStore();
    const cache = new LayeredCacheStore(l1, l2);
    await cache.set('clubs:p1', entry(['a'])); // queda en L1 y L2

    l2.failing = true; // se cae Redis

    // L1 sigue respondiendo sin romper.
    expect(await cache.get('clubs:p1')).toEqual(entry(['a']));
  });

  it('si el L2 está caído y L1 no tiene, devuelve undefined sin romper', async () => {
    const l1 = new InMemoryCacheStore();
    const l2 = new TogglableStore();
    l2.failing = true;
    const cache = new LayeredCacheStore(l1, l2);

    // No explota: devuelve undefined (el llamador irá al mock).
    expect(await cache.get('no-cacheado')).toBeUndefined();
  });

  it('si el L2 está caído, el set igual actualiza L1', async () => {
    const l1 = new InMemoryCacheStore();
    const l2 = new TogglableStore();
    l2.failing = true;
    const cache = new LayeredCacheStore(l1, l2);

    await cache.set('clubs:p1', entry(['a'])); // no debe romper

    expect(await l1.get('clubs:p1')).toEqual(entry(['a']));
  });
});

import { CacheEntry } from './cache-store';
import { RedisCacheStore, RedisLike } from './redis-cache.store';

// Fake mínimo de Redis: un Map en memoria + un scanStream que filtra por prefijo.
// Alcanza para verificar la lógica del store sin levantar un Redis real.
class FakeRedis implements RedisLike {
  private data = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }

  async set(key: string, value: string): Promise<'OK'> {
    this.data.set(key, value);
    return 'OK';
  }

  scanStream({ match }: { match: string }): AsyncGenerator<string[]> {
    const prefix = match.replace(/\*$/, '');
    const keys = [...this.data.keys()].filter((k) => k.startsWith(prefix));
    return (async function* () {
      yield keys;
    })();
  }

  async quit(): Promise<'OK'> {
    return 'OK';
  }
}

describe('RedisCacheStore', () => {
  const build = () => new RedisCacheStore(new FakeRedis());

  it('guarda y recupera una entrada (serializada como JSON)', async () => {
    const store = build();
    const entry: CacheEntry = { value: [{ id: 1 }], expiresAt: 123 };

    await store.set('clubs:p1', entry);

    expect(await store.get('clubs:p1')).toEqual(entry);
  });

  it('devuelve undefined si la clave no existe', async () => {
    expect(await build().get('no-existe')).toBeUndefined();
  });

  it('markStale marca la entrada como vencida conservando el valor', async () => {
    const store = build();
    await store.set('courts:1', { value: ['x'], expiresAt: 999 });

    await store.markStale('courts:1');

    expect(await store.get('courts:1')).toEqual({ value: ['x'], expiresAt: 0 });
  });

  it('markStaleByPrefix vence solo las claves que matchean el prefijo', async () => {
    const store = build();
    await store.set('slots:1:2:2026-07-05', { value: 'a', expiresAt: 999 });
    await store.set('slots:1:2:2026-07-06', { value: 'b', expiresAt: 999 });
    await store.set('slots:9:9:2026-07-05', { value: 'c', expiresAt: 999 });

    await store.markStaleByPrefix('slots:1:2:');

    expect((await store.get('slots:1:2:2026-07-05'))?.expiresAt).toBe(0);
    expect((await store.get('slots:1:2:2026-07-06'))?.expiresAt).toBe(0);
    // Otra cancha: no se toca.
    expect((await store.get('slots:9:9:2026-07-05'))?.expiresAt).toBe(999);
  });
});

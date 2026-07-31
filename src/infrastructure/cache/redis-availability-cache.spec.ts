import { CacheRepository } from './cache.repository';
import { cacheKeys } from './cache-keys';
import { RedisAvailabilityCache } from './redis-availability-cache';

describe('RedisAvailabilityCache', () => {
  let cache: SpyCacheRepository;
  let invalidator: RedisAvailabilityCache;

  beforeEach(() => {
    cache = new SpyCacheRepository();
    invalidator = new RedisAvailabilityCache(cache);
  });

  it('borra una sola clave al invalidar una cancha en una fecha', async () => {
    await invalidator.invalidateCourtAvailability(166, 733, '2022-08-25');

    expect(cache.deleted).toEqual(['slots:166:733:2022-08-25']);
    expect(cache.patterns).toEqual([]);
  });

  it('borra todos los slots del club al cambiar el horario de apertura', async () => {
    await invalidator.invalidateClubAvailability(166);

    expect(cache.patterns).toEqual(['slots:166:*']);
  });

  it('no toca los slots de otros clubes', async () => {
    cache.store.set('slots:166:733:2022-08-25', '[]');
    cache.store.set('slots:999:800:2022-08-25', '[]');

    await invalidator.invalidateClubAvailability(166);

    expect([...cache.store.keys()]).toEqual(['slots:999:800:2022-08-25']);
  });

  it('usa el índice de zona para invalidar el listado de clubes', async () => {
    cache.store.set(cacheKeys.clubZone(166), JSON.stringify('place-abc'));

    await invalidator.invalidateClub(166);

    expect(cache.deleted).toEqual(['clubs:place-abc']);
  });

  it('no borra nada si el club no tiene zona indexada', async () => {
    await invalidator.invalidateClub(166);

    expect(cache.deleted).toEqual([]);
    expect(cache.patterns).toEqual([]);
  });
});

class SpyCacheRepository implements CacheRepository {
  store = new Map<string, string>();
  deleted: string[] = [];
  patterns: string[] = [];

  async get<T>(key: string): Promise<T | undefined> {
    const raw = this.store.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, JSON.stringify(value));
  }
  async del(key: string): Promise<void> {
    this.deleted.push(key);
    this.store.delete(key);
  }
  async delByPattern(pattern: string): Promise<void> {
    this.patterns.push(pattern);
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    for (const key of [...this.store.keys()]) {
      if (regex.test(key)) {
        this.store.delete(key);
      }
    }
  }
}

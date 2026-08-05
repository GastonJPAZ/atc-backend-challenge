import { InMemoryCacheAdapter } from '../../infrastructure/cache/in-memory-cache.adapter';
import { CourtUpdatedEvent } from '../events/court-updated.event';
import { Court } from '../model/court';
import { CourtUpdatedHandler } from './court-updated.handler';

describe('CourtUpdatedHandler', () => {
  let cache: InMemoryCacheAdapter;
  let handler: CourtUpdatedHandler;

  beforeEach(() => {
    cache = new InMemoryCacheAdapter();
    handler = new CourtUpdatedHandler(cache);
  });

  it('invalidates the cached courts list for that club', async () => {
    const clubId = 1;
    const courts: Court[] = [{ id: 10 }, { id: 11 }];
    await cache.setCourts(clubId, courts);

    expect(await cache.getCourts(clubId)).toEqual(courts);

    await handler.handle(new CourtUpdatedEvent(clubId, 10, ['name']));

    expect(await cache.getCourts(clubId)).toBeUndefined();
  });
});
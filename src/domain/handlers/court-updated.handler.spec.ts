import { CourtUpdatedEvent } from '../events/court-updated.event';
import { CachePort } from '../ports/cache.port';
import { CourtUpdatedHandler } from './court-updated.handler';

const fakeCache = (): jest.Mocked<CachePort> => ({
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue(undefined),
  del: jest.fn().mockResolvedValue(undefined),
  delByPrefix: jest.fn().mockResolvedValue(undefined),
});

describe('CourtUpdatedHandler', () => {
  it('invalidates the courts list of the club (static info only)', async () => {
    const cache = fakeCache();
    const handler = new CourtUpdatedHandler(cache);

    await handler.handle(new CourtUpdatedEvent(7, 70, ['name']));

    expect(cache.del).toHaveBeenCalledWith('courts:7');
    expect(cache.delByPrefix).not.toHaveBeenCalled();
  });
});

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CachePort } from '../ports/cache.port';
import { ClubUpdatedHandler } from './club-updated.handler';

const fakeCache = (): jest.Mocked<CachePort> => ({
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue(undefined),
  del: jest.fn().mockResolvedValue(undefined),
  delByPrefix: jest.fn().mockResolvedValue(undefined),
});

describe('ClubUpdatedHandler', () => {
  it('invalidates only static club info when openhours did not change', async () => {
    const cache = fakeCache();
    const handler = new ClubUpdatedHandler(cache);

    await handler.handle(new ClubUpdatedEvent(1, ['attributes', 'logo_url']));

    expect(cache.delByPrefix).toHaveBeenCalledWith('clubs:');
    expect(cache.delByPrefix).not.toHaveBeenCalledWith('slots:1:');
  });

  it('also invalidates availability when openhours changed', async () => {
    const cache = fakeCache();
    const handler = new ClubUpdatedHandler(cache);

    await handler.handle(new ClubUpdatedEvent(1, ['openhours']));

    expect(cache.delByPrefix).toHaveBeenCalledWith('clubs:');
    expect(cache.delByPrefix).toHaveBeenCalledWith('slots:1:');
  });
});

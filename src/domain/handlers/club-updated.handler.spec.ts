import { ClubUpdatedEvent } from '../events/club-updated.event';
import { ClubUpdatedHandler } from './club-updated.handler';

describe('ClubUpdatedHandler', () => {
  it('invalidates the club zone cache when reverse key exists', async () => {
    const deletedKeys: string[][] = [];
    const cache = {
      get: jest.fn().mockResolvedValue({ value: 'zone-123', fresh: true }),
      set: jest.fn(),
      delete: jest.fn((...keys: string[]) => {
        deletedKeys.push(keys);
        return Promise.resolve();
      }),
      deleteByPrefix: jest.fn(),
    };
    const handler = new ClubUpdatedHandler(cache as any);

    await handler.handle(
      new ClubUpdatedEvent(42, ['attributes', 'logo_url']),
    );

    expect(cache.get).toHaveBeenCalledWith('club:42:placeId');
    expect(deletedKeys).toEqual([['clubs:zone-123']]);
  });

  it('also invalidates slots when fields include openhours', async () => {
    const deletedPrefixes: string[] = [];
    const cache = {
      get: jest.fn().mockResolvedValue({ value: 'zone-456', fresh: true }),
      set: jest.fn(),
      delete: jest.fn(),
      deleteByPrefix: jest.fn((prefix: string) => {
        deletedPrefixes.push(prefix);
        return Promise.resolve();
      }),
    };
    const handler = new ClubUpdatedHandler(cache as any);

    await handler.handle(
      new ClubUpdatedEvent(42, ['openhours']),
    );

    expect(deletedPrefixes).toContain('slots:42:');
  });

  it('does nothing when reverse key is missing', async () => {
    const cache = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn(),
      delete: jest.fn(),
      deleteByPrefix: jest.fn(),
    };
    const handler = new ClubUpdatedHandler(cache as any);

    await handler.handle(
      new ClubUpdatedEvent(99, ['attributes']),
    );

    expect(cache.delete).not.toHaveBeenCalled();
  });
});

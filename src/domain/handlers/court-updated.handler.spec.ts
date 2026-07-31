import { CourtUpdatedEvent } from '../events/court-updated.event';
import { CourtUpdatedHandler } from './court-updated.handler';

describe('CourtUpdatedHandler', () => {
  it('invalidates courts cache for the club', async () => {
    const deletedKeys: string[][] = [];
    const cache = {
      get: jest.fn(),
      set: jest.fn(),
      delete: jest.fn((...keys: string[]) => {
        deletedKeys.push(keys);
        return Promise.resolve();
      }),
      deleteByPrefix: jest.fn(),
    };
    const handler = new CourtUpdatedHandler(cache as any);

    await handler.handle(new CourtUpdatedEvent(5, 10, ['name']));

    expect(deletedKeys).toEqual([['courts:5']]);
  });
});

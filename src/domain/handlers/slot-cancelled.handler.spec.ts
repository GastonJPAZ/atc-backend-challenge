import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { SlotAvailableHandler } from './slot-cancelled.handler';

describe('SlotAvailableHandler', () => {
  it('invalidates all slots for the court', async () => {
    const deletedPrefixes: string[] = [];
    const cache = {
      get: jest.fn(),
      set: jest.fn(),
      delete: jest.fn(),
      deleteByPrefix: jest.fn((prefix: string) => {
        deletedPrefixes.push(prefix);
        return Promise.resolve();
      }),
    };
    const handler = new SlotAvailableHandler(cache as any);

    const slot = {
      price: 100,
      duration: 60,
      datetime: '2022-08-20T10:30:00-03:00',
      start: '10:30',
      end: '11:30',
      _priority: 1,
    };

    await handler.handle(new SlotAvailableEvent(1, 2, slot));

    expect(deletedPrefixes).toEqual(['slots:1:2:']);
  });
});

import { SlotAvailableEvent } from '../../../src/domain/events/slot-cancelled.event';
import { SlotAvailableHandler } from '../../../src/domain/handlers/slot-available.handler';
import { RedisService } from '../../../src/redis.service';

describe('SlotAvailableHandler', () => {
  let handler: SlotAvailableHandler;
  let redisService: jest.Mocked<RedisService>;

  beforeEach(() => {
    redisService = { deleteByPattern: jest.fn() } as any;
    handler = new SlotAvailableHandler(redisService);
  });

  it('should invalidate cache for slot available event', async () => {
    const slot = {
      price: 100,
      duration: 60,
      datetime: '2022-08-20T09:00',
      start: '09:00',
      end: '10:00',
      _priority: 0,
    };
    const event = new SlotAvailableEvent(1, 2, slot);
    await handler.handle(event);
    expect(redisService.deleteByPattern).toHaveBeenCalledWith(
      'availability:*:1:*',
    );
  });
});

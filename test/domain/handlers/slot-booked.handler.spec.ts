import { SlotBookedEvent } from '../../../src/domain/events/slot-booked.event';
import { SlotBookedHandler } from '../../../src/domain/handlers/slot-booked.handler';
import { RedisService } from '../../../src/redis.service';

describe('SlotBookedHandler', () => {
  let handler: SlotBookedHandler;
  let redisService: jest.Mocked<RedisService>;

  beforeEach(() => {
    redisService = { deleteByPattern: jest.fn() } as any;
    handler = new SlotBookedHandler(redisService);
  });

  it('should invalidate cache for slot booked event', async () => {
    const slot = {
      price: 100,
      duration: 60,
      datetime: '2022-08-20T09:00',
      start: '09:00',
      end: '10:00',
      _priority: 0,
    };
    const event = new SlotBookedEvent(1, 2, slot);
    await handler.handle(event);
    expect(redisService.deleteByPattern).toHaveBeenCalledWith(
      'availability:*:1:*',
    );
  });
});

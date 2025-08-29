import { CourtUpdatedEvent } from '../../../src/domain/events/court-updated.event';
import { CourtUpdatedHandler } from '../../../src/domain/handlers/court-updated.handler';
import { RedisService } from '../../../src/redis.service';

describe('CourtUpdatedHandler', () => {
  let handler: CourtUpdatedHandler;
  let redisService: jest.Mocked<RedisService>;

  beforeEach(() => {
    redisService = { deleteByPattern: jest.fn() } as any;
    handler = new CourtUpdatedHandler(redisService);
  });

  it('should invalidate cache for court updated event', async () => {
    const event = new CourtUpdatedEvent(1, 2, ['attributes']);
    await handler.handle(event);
    expect(redisService.deleteByPattern).toHaveBeenCalledWith(
      'availability:*:1:*',
    );
  });
});

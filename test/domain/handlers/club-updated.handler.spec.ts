import { ClubUpdatedEvent } from '../../../src/domain/events/club-updated.event';
import { ClubUpdatedHandler } from '../../../src/domain/handlers/club-updated.handler';
import { RedisService } from '../../../src/redis.service';

describe('ClubUpdatedHandler', () => {
  let handler: ClubUpdatedHandler;
  let redisService: jest.Mocked<RedisService>;

  beforeEach(() => {
    redisService = { deleteByPattern: jest.fn() } as any;
    handler = new ClubUpdatedHandler(redisService);
  });

  it('should invalidate cache for club on event', async () => {
    // Crea el evento con clubId y campos actualizados
    const event = new ClubUpdatedEvent(1, ['attributes', 'logo_url']);
    await handler.handle(event);
    expect(redisService.deleteByPattern).toHaveBeenCalledWith(
      'availability:*:1:*',
    );
  });
});

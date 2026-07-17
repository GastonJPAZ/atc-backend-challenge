import { RedisService } from '../../infrastructure/cache';
import { CourtUpdatedEvent } from '../events/court-updated.event';
import { CourtUpdatedHandler } from './court-updated.handler';

describe('CourtUpdatedHandler', () => {
  let handler: CourtUpdatedHandler;
  let redis: jest.Mocked<RedisService>;

  beforeEach(() => {
    redis = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delByPattern: jest.fn(),
    } as unknown as jest.Mocked<RedisService>;

    handler = new CourtUpdatedHandler(redis);
  });

  it('invalidates courts cache for the club', async () => {
    const event = new CourtUpdatedEvent(166, 733, ['name']);

    await handler.handle(event);

    expect(redis.del).toHaveBeenCalledWith('courts:166');
  });
});

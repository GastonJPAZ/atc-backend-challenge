import { RedisService } from '../../infrastructure/cache';
import { ClubUpdatedEvent } from '../events/club-updated.event';
import { ClubUpdatedHandler } from './club-updated.handler';

describe('ClubUpdatedHandler', () => {
  let handler: ClubUpdatedHandler;
  let redis: jest.Mocked<RedisService>;

  beforeEach(() => {
    redis = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delByPattern: jest.fn(),
    } as unknown as jest.Mocked<RedisService>;

    handler = new ClubUpdatedHandler(redis);
  });

  it('invalidates all slots for the club when openhours changes', async () => {
    const event = new ClubUpdatedEvent(166, ['openhours']);

    await handler.handle(event);

    expect(redis.delByPattern).toHaveBeenCalledWith('slots:166:*');
  });

  it('does not invalidate slots when openhours is not in fields', async () => {
    const event = new ClubUpdatedEvent(166, ['logo_url', 'background_url']);

    await handler.handle(event);

    expect(redis.delByPattern).not.toHaveBeenCalled();
  });
});

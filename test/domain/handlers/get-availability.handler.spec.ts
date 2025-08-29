import { GetAvailabilityQuery } from '../../../src/domain/commands/get-availaiblity.query';
import { GetAvailabilityHandler } from '../../../src/domain/handlers/get-availability.handler';
import { AlquilaTuCanchaClient } from '../../../src/domain/ports/aquila-tu-cancha.client';
import { RedisService } from '../../../src/redis.service';

describe('GetAvailabilityHandler', () => {
  let handler: GetAvailabilityHandler;
  let redisService: jest.Mocked<RedisService>;
  let client: jest.Mocked<AlquilaTuCanchaClient>;

  beforeEach(() => {
    redisService = {
      get: jest.fn(),
      set: jest.fn(),
    } as any;
    client = {
      getClubs: jest.fn(),
      getCourts: jest.fn(),
      getAvailableSlots: jest.fn(),
    } as any;
    handler = new GetAvailabilityHandler(client, redisService);
  });

  it('should return cached data if present', async () => {
    const cached = JSON.stringify([{ id: 1, courts: [] }]);
    redisService.get.mockResolvedValue(cached);
    const query = new GetAvailabilityQuery('testPlace', new Date('2022-08-20'));
    const result = await handler.execute(query);
    expect(redisService.get).toHaveBeenCalled();
    expect(result).toEqual([{ id: 1, courts: [] }]);
    expect(client.getClubs).not.toHaveBeenCalled();
  });

  it('should fetch from API and cache if not present', async () => {
    redisService.get.mockResolvedValue(null);
    client.getClubs.mockResolvedValue([{ id: 1 } as any]);
    client.getCourts.mockResolvedValue([{ id: 10 } as any]);
    client.getAvailableSlots.mockResolvedValue([
      {
        price: 100,
        duration: 60,
        datetime: '2022-08-20T09:00',
        start: '09:00',
        end: '10:00',
        _priority: 0,
      },
    ]);
    const query = new GetAvailabilityQuery('testPlace', new Date('2022-08-20'));
    const result = await handler.execute(query);
    expect(client.getClubs).toHaveBeenCalledWith('testPlace');
    expect(client.getCourts).toHaveBeenCalledWith(1);
    expect(client.getAvailableSlots).toHaveBeenCalledWith(
      1,
      10,
      new Date('2022-08-20'),
    );
    expect(redisService.set).toHaveBeenCalled();
    expect(result[0].courts[0].available[0].price).toBe(100);
  });
});

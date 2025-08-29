import { RedisService } from '../src/redis.service';

describe('RedisService', () => {
  let redisService: RedisService;
  let client: any;

  beforeEach(() => {
    client = {
      isOpen: false,
      connect: jest.fn(),
      disconnect: jest.fn(),
      get: jest.fn(),
      set: jest.fn(),
      keys: jest.fn(),
      del: jest.fn(),
    };
    redisService = new RedisService(client);
  });

  it('should connect on module init if not open', async () => {
    await redisService.onModuleInit();
    expect(client.connect).toHaveBeenCalled();
  });

  it('should disconnect on module destroy if open', async () => {
    client.isOpen = true;
    await redisService.onModuleDestroy();
    expect(client.disconnect).toHaveBeenCalled();
  });

  it('should get value for key', async () => {
    client.get.mockResolvedValue('value');
    const result = await redisService.get('key');
    expect(result).toBe('value');
    expect(client.get).toHaveBeenCalledWith('key');
  });

  it('should set value with ttl', async () => {
    await redisService.set('key', 'value', 60);
    expect(client.set).toHaveBeenCalledWith('key', 'value', { EX: 60 });
  });

  it('should set value without ttl', async () => {
    await redisService.set('key', 'value');
    expect(client.set).toHaveBeenCalledWith('key', 'value');
  });

  it('should delete keys by pattern', async () => {
    client.keys.mockResolvedValue(['a', 'b']);
    await redisService.deleteByPattern('pattern');
    expect(client.keys).toHaveBeenCalledWith('pattern');
    expect(client.del).toHaveBeenCalledWith(['a', 'b']);
  });

  it('should not delete if no keys found', async () => {
    client.keys.mockResolvedValue([]);
    await redisService.deleteByPattern('pattern');
    expect(client.del).not.toHaveBeenCalled();
  });
});

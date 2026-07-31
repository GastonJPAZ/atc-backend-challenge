const mockRedis = {
  get: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
  scan: jest.fn(),
  quit: jest.fn(),
  connect: jest.fn().mockResolvedValue(undefined),
};

jest.mock('ioredis', () => ({ default: jest.fn(() => mockRedis) }));

import { RedisCacheService } from './redis-cache.service';

describe('RedisCacheService', () => {
  let service: RedisCacheService;

  beforeEach(() => {
    jest.clearAllMocks();
    const config = {
      get: jest.fn().mockReturnValue('redis://localhost:6379'),
    };
    service = new RedisCacheService(config as any);
  });

  describe('set', () => {
    it('stores payload with a 7-day hard TTL and computes freshUntil', async () => {
      await service.set('slots:1:2:2022-12-05', [], 60);

      expect(mockRedis.set).toHaveBeenCalledTimes(1);
      const [key, payload, mode, hardTtl] = mockRedis.set.mock.calls[0];
      expect(key).toBe('slots:1:2:2022-12-05');
      expect(mode).toBe('EX');
      expect(hardTtl).toBe(7 * 24 * 60 * 60);

      const parsed = JSON.parse(payload);
      expect(parsed.value).toEqual([]);
      const expectedFreshUntil = Date.now() + 60 * 1000;
      expect(Math.abs(parsed.freshUntil - expectedFreshUntil)).toBeLessThan(
        1000,
      );
    });
  });

  describe('get', () => {
    it('returns fresh true when freshUntil is in the future', async () => {
      mockRedis.get.mockResolvedValue(
        JSON.stringify({ value: [1, 2], freshUntil: Date.now() + 60000 }),
      );

      const entry = await service.get<number[]>('clubs:place-1');

      expect(entry).toEqual({ value: [1, 2], fresh: true });
    });

    it('returns fresh false when freshUntil is in the past', async () => {
      mockRedis.get.mockResolvedValue(
        JSON.stringify({ value: [1, 2], freshUntil: 0 }),
      );

      const entry = await service.get<number[]>('clubs:place-1');

      expect(entry).toEqual({ value: [1, 2], fresh: false });
    });
  });

  describe('deleteByPrefix', () => {
    it('scans by prefix and deletes the found keys', async () => {
      mockRedis.scan.mockResolvedValueOnce([
        '0',
        ['slots:1:2:a', 'slots:1:2:b'],
      ]);
      mockRedis.del.mockResolvedValue(2);

      await service.deleteByPrefix('slots:1:2:');

      expect(mockRedis.scan).toHaveBeenCalledWith(
        '0',
        'MATCH',
        'slots:1:2:*',
        'COUNT',
        100,
      );
      expect(mockRedis.del).toHaveBeenCalledWith('slots:1:2:a', 'slots:1:2:b');
    });
  });
});

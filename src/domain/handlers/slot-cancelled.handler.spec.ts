import { RedisService } from '../../infrastructure/cache';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { Slot } from '../model/slot';
import { SlotCancelledHandler } from './slot-cancelled.handler';

describe('SlotCancelledHandler', () => {
  let handler: SlotCancelledHandler;
  let redis: jest.Mocked<RedisService>;

  const existingSlots: Slot[] = [
    {
      price: 100,
      duration: 60,
      datetime: '2022-08-19 10:00',
      start: '10:00',
      end: '11:00',
      _priority: 0,
    },
    {
      price: 100,
      duration: 60,
      datetime: '2022-08-19 12:00',
      start: '12:00',
      end: '13:00',
      _priority: 0,
    },
  ];

  beforeEach(() => {
    redis = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delByPattern: jest.fn(),
    } as unknown as jest.Mocked<RedisService>;

    handler = new SlotCancelledHandler(redis);
  });

  it('adds the cancelled slot back to cache sorted by start', async () => {
    redis.get.mockResolvedValue(existingSlots);

    const event = new SlotAvailableEvent(1, 100, {
      price: 100,
      duration: 60,
      datetime: '2022-08-19 11:00',
      start: '11:00',
      end: '12:00',
      _priority: 0,
    });

    await handler.handle(event);

    expect(redis.get).toHaveBeenCalledWith('slots:1:100:2022-08-19');
    expect(redis.set).toHaveBeenCalledWith(
      'slots:1:100:2022-08-19',
      [
        {
          price: 100,
          duration: 60,
          datetime: '2022-08-19 10:00',
          start: '10:00',
          end: '11:00',
          _priority: 0,
        },
        {
          price: 100,
          duration: 60,
          datetime: '2022-08-19 11:00',
          start: '11:00',
          end: '12:00',
          _priority: 0,
        },
        {
          price: 100,
          duration: 60,
          datetime: '2022-08-19 12:00',
          start: '12:00',
          end: '13:00',
          _priority: 0,
        },
      ],
      expect.any(Number),
    );
  });

  it('initializes cache when no slots exist for that date', async () => {
    redis.get.mockResolvedValue(null);

    const event = new SlotAvailableEvent(1, 100, {
      price: 100,
      duration: 60,
      datetime: '2022-08-19 11:00',
      start: '11:00',
      end: '12:00',
      _priority: 0,
    });

    await handler.handle(event);

    expect(redis.set).toHaveBeenCalledWith(
      'slots:1:100:2022-08-19',
      [
        {
          price: 100,
          duration: 60,
          datetime: '2022-08-19 11:00',
          start: '11:00',
          end: '12:00',
          _priority: 0,
        },
      ],
      expect.any(Number),
    );
  });

  it('does nothing if the slot is already in cache', async () => {
    redis.get.mockResolvedValue(existingSlots);

    const event = new SlotAvailableEvent(1, 100, {
      price: 100,
      duration: 60,
      datetime: '2022-08-19 10:00',
      start: '10:00',
      end: '11:00',
      _priority: 0,
    });

    await handler.handle(event);

    expect(redis.set).not.toHaveBeenCalled();
  });
});

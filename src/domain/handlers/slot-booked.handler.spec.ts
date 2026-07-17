import { RedisService } from '../../infrastructure/cache';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { Slot } from '../model/slot';
import { SlotBookedHandler } from './slot-booked.handler';

describe('SlotBookedHandler', () => {
  let handler: SlotBookedHandler;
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
  ];

  beforeEach(() => {
    redis = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delByPattern: jest.fn(),
    } as unknown as jest.Mocked<RedisService>;

    handler = new SlotBookedHandler(redis);
  });

  it('removes the booked slot from cache', async () => {
    redis.get.mockResolvedValue(existingSlots);

    const event = new SlotBookedEvent(1, 100, {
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
          datetime: '2022-08-19 12:00',
          start: '12:00',
          end: '13:00',
          _priority: 0,
        },
      ],
      expect.any(Number),
    );
  });

  it('does nothing when no cache exists for that slot', async () => {
    redis.get.mockResolvedValue(null);

    const event = new SlotBookedEvent(1, 100, {
      price: 100,
      duration: 60,
      datetime: '2022-08-19 11:00',
      start: '11:00',
      end: '12:00',
      _priority: 0,
    });

    await handler.handle(event);

    expect(redis.set).not.toHaveBeenCalled();
  });
});

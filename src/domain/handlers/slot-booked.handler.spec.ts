import { SlotBookedEvent } from '../events/slot-booked.event';
import { AvailabilityCache } from '../ports/availability-cache';
import { AlquilaTuCanchaClient } from '../ports/aquila-tu-cancha.client';
import { SlotBookedHandler } from './slot-booked.handler';

describe('SlotBookedHandler', () => {
  it('invalidates the slots for the event court and date', async () => {
    const cache = {
      invalidateSlots: jest.fn(),
      setSlots: jest.fn(),
    } as unknown as jest.Mocked<AvailabilityCache>;
    const client = {
      getAvailableSlots: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<AlquilaTuCanchaClient>;
    const handler = new SlotBookedHandler(cache, client);
    const slot = {
      price: 100,
      duration: 60,
      datetime: '2026-07-20T10:00:00.000Z',
      start: '10:00',
      end: '11:00',
      _priority: 1,
    };

    await handler.handle(new SlotBookedEvent(1, 2, slot));

    expect(cache.invalidateSlots).toHaveBeenCalledTimes(1);
    const [clubId, courtId, date] = cache.invalidateSlots.mock.calls[0];
    expect(clubId).toBe(1);
    expect(courtId).toBe(2);
    expect(date).toEqual(expect.any(Date));
    expect(date.toISOString().slice(0, 10)).toBe('2026-07-20');
  });
});

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { AvailabilityCache } from '../ports/availability-cache';
import { AlquilaTuCanchaClient } from '../ports/aquila-tu-cancha.client';
import { ClubUpdatedHandler } from './club-updated.handler';

describe('ClubUpdatedHandler', () => {
  it('invalidates seven days of slots for every court when openhours changes', async () => {
    const cache = cacheMock();
    cache.getClubPlace.mockResolvedValue('place');
    cache.getClubCourtKeys.mockResolvedValue(['10', '11']);
    const client = clientMock();
    client.getClubs.mockResolvedValue([{ id: 1 }]);
    client.getCourts.mockResolvedValue([{ id: 10 }, { id: 11 }]);
    const handler = new ClubUpdatedHandler(cache, client);

    await handler.handle(new ClubUpdatedEvent(1, ['openhours']));

    expect(cache.invalidateSlots).toHaveBeenCalledTimes(14);
    expect(cache.invalidateSlots).toHaveBeenCalledWith(1, 10, expect.any(Date));
    expect(cache.invalidateSlots).toHaveBeenCalledWith(1, 11, expect.any(Date));
    expect(cache.setCourts).toHaveBeenCalledWith(1, [{ id: 10 }, { id: 11 }]);
  });

  it('does not invalidate slots when openhours does not change', async () => {
    const cache = cacheMock();
    cache.getClubPlace.mockResolvedValue('place');
    const client = clientMock();
    client.getClubs.mockResolvedValue([{ id: 1 }]);
    const handler = new ClubUpdatedHandler(cache, client);

    await handler.handle(new ClubUpdatedEvent(1, ['attributes']));

    expect(cache.invalidateSlots).not.toHaveBeenCalled();
    expect(cache.setClubs).toHaveBeenCalledWith('place', [{ id: 1 }]);
  });
});

function cacheMock(): jest.Mocked<AvailabilityCache> {
  return {
    getClubs: jest.fn(),
    getStaleClubs: jest.fn(),
    setClubs: jest.fn(),
    getCourts: jest.fn(),
    getStaleCourts: jest.fn(),
    setCourts: jest.fn(),
    getSlots: jest.fn(),
    getStaleSlots: jest.fn(),
    setSlots: jest.fn(),
    invalidateSlots: jest.fn(),
    invalidateCourts: jest.fn(),
    setClubPlace: jest.fn(),
    getClubPlace: jest.fn(),
    getClubCourtKeys: jest.fn(),
  };
}

function clientMock(): jest.Mocked<AlquilaTuCanchaClient> {
  return {
    getClubs: jest.fn(),
    getCourts: jest.fn(),
    getAvailableSlots: jest.fn(),
  };
}

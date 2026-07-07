import { Logger } from '@nestjs/common';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CourtUpdatedEvent } from '../events/court-updated.event';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { AvailabilityService } from '../services/availability.service';
import { ClubUpdatedHandler } from './club-updated.handler';
import { CourtUpdatedHandler } from './court-updated.handler';
import { SlotBookedHandler } from './slot-booked.handler';
import { SlotCancelledHandler } from './slot-cancelled.handler';

describe('event handlers', () => {
  let availability: jest.Mocked<
    Pick<
      AvailabilityService,
      'onSlotBooked' | 'onSlotCancelled' | 'onCourtUpdated' | 'onClubUpdated'
    >
  >;

  beforeEach(() => {
    availability = {
      onSlotBooked: jest.fn().mockResolvedValue(undefined),
      onSlotCancelled: jest.fn().mockResolvedValue(undefined),
      onCourtUpdated: jest.fn().mockResolvedValue(undefined),
      onClubUpdated: jest.fn().mockResolvedValue(undefined),
    };
  });

  const service = () => availability as unknown as AvailabilityService;

  const slot = {
    price: 4000,
    duration: 60,
    datetime: '2022-12-05 09:00',
    start: '09:00',
    end: '10:00',
    _priority: 0,
  };

  it('SlotBookedHandler patches the booked slot', async () => {
    await new SlotBookedHandler(service()).handle(
      new SlotBookedEvent(1, 10, slot),
    );

    expect(availability.onSlotBooked).toHaveBeenCalledWith(1, 10, slot);
  });

  it('SlotCancelledHandler restores the cancelled slot', async () => {
    await new SlotCancelledHandler(service()).handle(
      new SlotAvailableEvent(1, 10, slot),
    );

    expect(availability.onSlotCancelled).toHaveBeenCalledWith(1, 10, slot);
  });

  it('ClubUpdatedHandler invalidates the club cache', async () => {
    await new ClubUpdatedHandler(service()).handle(
      new ClubUpdatedEvent(5, ['openhours']),
    );

    expect(availability.onClubUpdated).toHaveBeenCalledWith(5, ['openhours']);
  });

  it('CourtUpdatedHandler invalidates the courts of the club', async () => {
    await new CourtUpdatedHandler(service()).handle(
      new CourtUpdatedEvent(5, 7, ['name']),
    );

    expect(availability.onCourtUpdated).toHaveBeenCalledWith(5);
  });

  it('logs instead of throwing when the service rejects', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    availability.onSlotBooked.mockRejectedValue(new Error('cache is down'));

    await expect(
      new SlotBookedHandler(service()).handle(
        new SlotBookedEvent(1, 10, slot),
      ),
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('cache is down'),
    );
    errorSpy.mockRestore();
  });
});

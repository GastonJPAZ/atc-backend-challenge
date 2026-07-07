import { EventBus } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../../domain/events/club-updated.event';
import { CourtUpdatedEvent } from '../../domain/events/court-updated.event';
import { SlotBookedEvent } from '../../domain/events/slot-booked.event';
import { SlotAvailableEvent } from '../../domain/events/slot-cancelled.event';
import { EventsController, ExternalEventDTO } from './events.controller';

describe('EventsController', () => {
  let eventBus: { publish: jest.Mock };
  let controller: EventsController;

  beforeEach(() => {
    eventBus = { publish: jest.fn() };
    controller = new EventsController(eventBus as unknown as EventBus);
  });

  const slot = {
    price: 4000,
    duration: 60,
    datetime: '2022-12-05 09:00',
    start: '09:00',
    end: '10:00',
    _priority: 0,
  };

  it('publishes SlotBookedEvent for booking_created', async () => {
    await controller.receiveEvent({
      type: 'booking_created',
      clubId: 1,
      courtId: 10,
      slot,
    } as ExternalEventDTO);

    expect(eventBus.publish).toHaveBeenCalledWith(
      new SlotBookedEvent(1, 10, slot),
    );
  });

  it('publishes SlotAvailableEvent for booking_cancelled', async () => {
    await controller.receiveEvent({
      type: 'booking_cancelled',
      clubId: 1,
      courtId: 10,
      slot,
    } as ExternalEventDTO);

    expect(eventBus.publish).toHaveBeenCalledWith(
      new SlotAvailableEvent(1, 10, slot),
    );
  });

  it('publishes ClubUpdatedEvent for club_updated', async () => {
    await controller.receiveEvent({
      type: 'club_updated',
      clubId: 5,
      fields: ['openhours'],
    } as ExternalEventDTO);

    expect(eventBus.publish).toHaveBeenCalledWith(
      new ClubUpdatedEvent(5, ['openhours']),
    );
  });

  it('publishes CourtUpdatedEvent for court_updated', async () => {
    await controller.receiveEvent({
      type: 'court_updated',
      clubId: 5,
      courtId: 7,
      fields: ['name'],
    } as ExternalEventDTO);

    expect(eventBus.publish).toHaveBeenCalledWith(
      new CourtUpdatedEvent(5, 7, ['name']),
    );
  });
});

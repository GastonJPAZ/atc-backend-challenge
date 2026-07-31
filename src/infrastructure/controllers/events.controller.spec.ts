import { EventBus } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../../domain/events/club-updated.event';
import { CourtUpdatedEvent } from '../../domain/events/court-updated.event';
import { SlotBookedEvent } from '../../domain/events/slot-booked.event';
import { SlotAvailableEvent } from '../../domain/events/slot-cancelled.event';
import { EventsController, ExternalEventDTO } from './events.controller';

describe('EventsController', () => {
  const slot = {
    price: 1000,
    duration: 60,
    datetime: '2026-07-21 10:00',
    start: '10:00',
    end: '11:00',
    _priority: 0,
  };
  let publish: jest.Mock;
  let controller: EventsController;

  beforeEach(() => {
    publish = jest.fn();
    controller = new EventsController({ publish } as unknown as EventBus);
  });

  it.each([
    [{ type: 'booking_created', clubId: 1, courtId: 2, slot }, SlotBookedEvent],
    [
      { type: 'booking_cancelled', clubId: 1, courtId: 2, slot },
      SlotAvailableEvent,
    ],
    [
      { type: 'club_updated', clubId: 1, fields: ['openhours'] },
      ClubUpdatedEvent,
    ],
    [
      { type: 'court_updated', clubId: 1, courtId: 2, fields: ['name'] },
      CourtUpdatedEvent,
    ],
  ])('maps %s to its internal domain event', async (dto, EventType) => {
    await controller.receiveEvent(dto as ExternalEventDTO);

    expect(publish).toHaveBeenCalledWith(expect.any(EventType));
  });
});

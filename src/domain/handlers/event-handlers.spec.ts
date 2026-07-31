import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CourtUpdatedEvent } from '../events/court-updated.event';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { Slot } from '../model/slot';
import { AvailabilityCache } from '../ports/availability-cache';
import { ClubUpdatedHandler } from './club-updated.handler';
import { CourtUpdatedHandler } from './court-updated.handler';
import { SlotBookedHandler } from './slot-booked.handler';
import { SlotCancelledHandler } from './slot-cancelled.handler';

describe('Handlers de eventos', () => {
  let cache: FakeAvailabilityCache;

  beforeEach(() => {
    cache = new FakeAvailabilityCache();
  });

  describe('SlotBookedHandler', () => {
    it('invalida la disponibilidad de la cancha en la fecha del slot', async () => {
      const handler = new SlotBookedHandler(cache);

      await handler.handle(
        new SlotBookedEvent(166, 733, slot('2022-08-25 10:30')),
      );

      expect(cache.courtAvailability).toEqual([[166, 733, '2022-08-25']]);
    });

    it('no invalida nada más', async () => {
      const handler = new SlotBookedHandler(cache);

      await handler.handle(
        new SlotBookedEvent(166, 733, slot('2022-08-25 10:30')),
      );

      expect(cache.clubAvailability).toEqual([]);
      expect(cache.courts).toEqual([]);
      expect(cache.clubs).toEqual([]);
    });
  });

  describe('SlotCancelledHandler', () => {
    it('invalida la disponibilidad de la cancha en la fecha del slot', async () => {
      const handler = new SlotCancelledHandler(cache);

      await handler.handle(
        new SlotAvailableEvent(555, 1707, slot('2022-08-26 18:00')),
      );

      expect(cache.courtAvailability).toEqual([[555, 1707, '2022-08-26']]);
    });
  });

  describe('CourtUpdatedHandler', () => {
    it('invalida las canchas del club pero no la disponibilidad', async () => {
      const handler = new CourtUpdatedHandler(cache);

      await handler.handle(new CourtUpdatedEvent(166, 733, ['name']));

      expect(cache.courts).toEqual([166]);
      expect(cache.clubAvailability).toEqual([]);
      expect(cache.courtAvailability).toEqual([]);
    });
  });

  describe('ClubUpdatedHandler', () => {
    it('invalida solo el club cuando cambian campos que no afectan la disponibilidad', async () => {
      const handler = new ClubUpdatedHandler(cache);

      await handler.handle(
        new ClubUpdatedEvent(166, ['attributes', 'logo_url']),
      );

      expect(cache.clubs).toEqual([166]);
      expect(cache.clubAvailability).toEqual([]);
    });

    it('invalida también la disponibilidad cuando cambia openhours', async () => {
      const handler = new ClubUpdatedHandler(cache);

      await handler.handle(new ClubUpdatedEvent(166, ['openhours']));

      expect(cache.clubs).toEqual([166]);
      expect(cache.clubAvailability).toEqual([166]);
    });

    it('detecta openhours aunque venga mezclado con otros campos', async () => {
      const handler = new ClubUpdatedHandler(cache);

      await handler.handle(
        new ClubUpdatedEvent(166, ['logo_url', 'openhours', 'attributes']),
      );

      expect(cache.clubAvailability).toEqual([166]);
    });

    it('soporta un evento sin campos', async () => {
      const handler = new ClubUpdatedHandler(cache);

      await handler.handle(new ClubUpdatedEvent(166, []));

      expect(cache.clubs).toEqual([166]);
      expect(cache.clubAvailability).toEqual([]);
    });
  });
});

function slot(datetime: string): Slot {
  return {
    price: 4000,
    duration: 60,
    datetime,
    start: datetime.split(' ')[1],
    end: '11:30',
    _priority: 0,
  };
}

class FakeAvailabilityCache implements AvailabilityCache {
  courtAvailability: [number, number, string][] = [];
  clubAvailability: number[] = [];
  courts: number[] = [];
  clubs: number[] = [];

  async invalidateCourtAvailability(
    clubId: number,
    courtId: number,
    date: string,
  ): Promise<void> {
    this.courtAvailability.push([clubId, courtId, date]);
  }
  async invalidateClubAvailability(clubId: number): Promise<void> {
    this.clubAvailability.push(clubId);
  }
  async invalidateCourts(clubId: number): Promise<void> {
    this.courts.push(clubId);
  }
  async invalidateClub(clubId: number): Promise<void> {
    this.clubs.push(clubId);
  }
}

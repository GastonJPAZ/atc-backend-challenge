import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CourtUpdatedEvent } from '../events/court-updated.event';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { Slot } from '../model/slot';
import { AvailabilityCache } from '../ports/availability-cache';
import { ClubUpdatedHandler } from './club-updated.handler';
import { CourtUpdatedHandler } from './court-updated.handler';
import { SlotsChangedHandler } from './slots-changed.handler';

describe('event handlers (invalidación de cache)', () => {
  let cache: jest.Mocked<AvailabilityCache>;

  beforeEach(() => {
    cache = {
      invalidateCourtSlots: jest.fn(),
      invalidateCourts: jest.fn(),
      invalidateClubs: jest.fn(),
      invalidateClubSlots: jest.fn(),
    };
  });

  // Slot mínimo de prueba con la fecha/hora indicada.
  const slotAt = (datetime: string): Slot => ({
    price: 0,
    duration: 60,
    datetime,
    start: '',
    end: '',
    _priority: 0,
  });

  describe('SlotsChangedHandler', () => {
    // ignora e invalida todas las fechas de la cancha.
    it('invalida la disponibilidad de la cancha (todas las fechas) al ocuparse un turno', () => {
      new SlotsChangedHandler(cache).handle(
        new SlotBookedEvent(1, 2, slotAt('2022-08-20 10:30')),
      );
      expect(cache.invalidateCourtSlots).toHaveBeenCalledWith(1, 2);
    });

    it('invalida la disponibilidad de la cancha (todas las fechas) al liberarse un turno', () => {
      new SlotsChangedHandler(cache).handle(
        new SlotAvailableEvent(3, 4, slotAt('2022-08-20 09:00')),
      );
      expect(cache.invalidateCourtSlots).toHaveBeenCalledWith(3, 4);
    });
  });

  describe('CourtUpdatedHandler', () => {
    it('invalida el listado de canchas del club y no toca la disponibilidad', () => {
      new CourtUpdatedHandler(cache).handle(
        new CourtUpdatedEvent(1, 2, ['name']),
      );
      expect(cache.invalidateCourts).toHaveBeenCalledWith(1);
      expect(cache.invalidateClubSlots).not.toHaveBeenCalled();
    });
  });

  describe('ClubUpdatedHandler', () => {
    it('invalida solo los clubs cuando cambian datos estáticos', () => {
      new ClubUpdatedHandler(cache).handle(
        new ClubUpdatedEvent(1, ['attributes', 'logo_url']),
      );
      expect(cache.invalidateClubs).toHaveBeenCalled();
      expect(cache.invalidateClubSlots).not.toHaveBeenCalled();
    });

    it('también invalida la disponibilidad cuando cambian los openhours', () => {
      new ClubUpdatedHandler(cache).handle(
        new ClubUpdatedEvent(1, ['openhours']),
      );
      expect(cache.invalidateClubs).toHaveBeenCalled();
      expect(cache.invalidateClubSlots).toHaveBeenCalledWith(1);
    });
  });
});

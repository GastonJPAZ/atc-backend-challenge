import { ClubUpdatedEvent } from '../events/club-updated.event';
import { CourtUpdatedEvent } from '../events/court-updated.event';
import { SlotBookedEvent } from '../events/slot-booked.event';
import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import { Slot } from '../model/slot';
import { CacheInvalidator } from '../ports/cache-invalidator';
import { ClubUpdatedHandler } from './club-updated.handler';
import { CourtUpdatedHandler } from './court-updated.handler';
import { SlotBookedHandler } from './slot-booked.handler';
import { SlotAvailableHandler } from './slot-cancelled.handler';

// Agregado por Iván Bazán: specs de los handlers de eventos (Fase 5). Los handlers son delgados a
// propósito —toda la mecánica de claves vive en el invalidador— así que estos tests verifican
// exactamente una cosa: que cada evento traduzca a la INTENCIÓN correcta, y en particular que no
// invaliden de más. Invalidar de más no rompe la correctitud, pero tira caché válido y obliga a
// re-consultar al mock, gastando presupuesto de un rate limit de 60/min.

const CLUB_ID = 578;
const COURT_ID = 1786;

// La fecha cruda del mock, la que viaja dentro de los eventos booking_*. Se incluye para dejar
// explícito que los handlers la reciben y NO la usan.
const slotDelEvento: Slot = {
  price: 4000,
  duration: 60,
  datetime: '2022-08-20 10:00',
  start: '10:00',
  end: '11:00',
  _priority: 0,
};

describe('Handlers de invalidación por eventos', () => {
  let invalidator: SpyInvalidator;

  beforeEach(() => {
    invalidator = new SpyInvalidator();
  });

  describe('SlotBookedHandler (booking_created)', () => {
    it('invalida los slots de la cancha afectada', async () => {
      await new SlotBookedHandler(invalidator).handle(
        new SlotBookedEvent(CLUB_ID, COURT_ID, slotDelEvento),
      );

      expect(invalidator.calls).toEqual([
        ['invalidateCourtSlots', CLUB_ID, COURT_ID],
      ]);
    });
  });

  describe('SlotAvailableHandler (booking_cancelled)', () => {
    it('invalida los slots de la cancha afectada', async () => {
      await new SlotAvailableHandler(invalidator).handle(
        new SlotAvailableEvent(CLUB_ID, COURT_ID, slotDelEvento),
      );

      expect(invalidator.calls).toEqual([
        ['invalidateCourtSlots', CLUB_ID, COURT_ID],
      ]);
    });
  });

  describe('CourtUpdatedHandler', () => {
    it('invalida la lista de canchas del club, sin tocar slots', async () => {
      await new CourtUpdatedHandler(invalidator).handle(
        new CourtUpdatedEvent(CLUB_ID, COURT_ID, ['name']),
      );

      expect(invalidator.calls).toEqual([['invalidateClubCourts', CLUB_ID]]);
    });

    // Agregado por Iván Bazán: `fields: []` es un caso real — el mock filtra los campos con
    // `Math.random() > 0.5` (mock/server.js:196), así que llega seguido.
    it('con fields vacío no invalida nada', async () => {
      await new CourtUpdatedHandler(invalidator).handle(
        new CourtUpdatedEvent(CLUB_ID, COURT_ID, []),
      );

      expect(invalidator.calls).toEqual([]);
    });
  });

  describe('ClubUpdatedHandler', () => {
    it('sin openhours invalida sólo el estático del club', async () => {
      await new ClubUpdatedHandler(invalidator).handle(
        new ClubUpdatedEvent(CLUB_ID, ['logo_url', 'background_url']),
      );

      expect(invalidator.calls).toEqual([['invalidateClubStatic', CLUB_ID]]);
    });

    // Agregado por Iván Bazán: `openhours` cambia el horario de apertura y por lo tanto qué slots
    // existen, así que es el único campo que arrastra la disponibilidad de todo el club.
    it('con openhours invalida además los slots de todas las canchas', async () => {
      await new ClubUpdatedHandler(invalidator).handle(
        new ClubUpdatedEvent(CLUB_ID, ['attributes', 'openhours']),
      );

      expect(invalidator.calls).toEqual([
        ['invalidateClubStatic', CLUB_ID],
        ['invalidateAllClubSlots', CLUB_ID],
      ]);
    });

    it('con fields vacío no invalida nada', async () => {
      await new ClubUpdatedHandler(invalidator).handle(
        new ClubUpdatedEvent(CLUB_ID, []),
      );

      expect(invalidator.calls).toEqual([]);
    });
  });
});

// Agregado por Iván Bazán: espía que registra las intenciones en orden. Se afirma sobre la lista
// COMPLETA de llamadas y no con `toHaveBeenCalledWith`, para que una invalidación de más falle el
// test en vez de pasar desapercibida.
class SpyInvalidator implements CacheInvalidator {
  readonly calls: Array<[string, ...number[]]> = [];

  async invalidateCourtSlots(clubId: number, courtId: number): Promise<void> {
    this.calls.push(['invalidateCourtSlots', clubId, courtId]);
  }

  async invalidateClubCourts(clubId: number): Promise<void> {
    this.calls.push(['invalidateClubCourts', clubId]);
  }

  async invalidateClubStatic(clubId: number): Promise<void> {
    this.calls.push(['invalidateClubStatic', clubId]);
  }

  async invalidateAllClubSlots(clubId: number): Promise<void> {
    this.calls.push(['invalidateAllClubSlots', clubId]);
  }
}

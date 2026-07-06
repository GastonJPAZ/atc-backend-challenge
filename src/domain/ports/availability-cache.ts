// Puerto para invalidar el cache cuando llega un evento del mock.
export const AVAILABILITY_CACHE = 'AVAILABILITY_CACHE';

export interface AvailabilityCache {
  // Invalida la disponibilidad de una cancha (todas las fechas).
  invalidateCourtSlots(clubId: number, courtId: number): void;

  // Invalida el listado de canchas de un club.
  invalidateCourts(clubId: number): void;

  // Invalida los listados de clubs.
  invalidateClubs(): void;

  // Invalida toda la disponibilidad de un club.
  invalidateClubSlots(clubId: number): void;
}

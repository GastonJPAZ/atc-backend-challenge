export const AVAILABILITY_CACHE = 'AVAILABILITY_CACHE';

/**
 * Puerto que usan los handlers de eventos para avisar que un dato dejó de ser
 * válido.
 *
 * Está expresado en términos del dominio ("la disponibilidad de esta cancha
 * caducó") y no de la tecnología: el dominio no sabe si atrás hay Redis, un
 * Map en memoria o nada.
 *
 * Ninguna implementación debe propagar errores: si la invalidación falla, los
 * TTLs siguen siendo la red de seguridad.
 */
export interface AvailabilityCache {
  /** La disponibilidad de una cancha en una fecha puntual. */
  invalidateCourtAvailability(
    clubId: number,
    courtId: number,
    date: string,
  ): Promise<void>;

  /** La disponibilidad de todas las canchas de un club, en todas las fechas. */
  invalidateClubAvailability(clubId: number): Promise<void>;

  /** Los datos estáticos de las canchas de un club. */
  invalidateCourts(clubId: number): Promise<void>;

  /** Los datos estáticos de un club. */
  invalidateClub(clubId: number): Promise<void>;
}

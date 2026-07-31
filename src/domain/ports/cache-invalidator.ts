// Agregado por Iván Bazán: puerto de invalidación. Con él los handlers de eventos expresan
// INTENCIONES ("invalidá los slots de esta cancha") en vez de mecánica de claves, y la resolución
// de índices vive en un solo lugar. Sin él, tres handlers distintos duplicarían la misma lógica.
export const CACHE_INVALIDATOR = 'CACHE_INVALIDATOR';

// Agregado por Iván Bazán: CONTRATO — ninguna implementación puede lanzar. No es estilo: estos
// métodos corren dentro de handlers del EventBus de Nest CQRS, que no traga los rechazos de sus
// handlers — quedan como unhandled rejection y Node termina el proceso. Absorberlos es seguro
// porque no poder invalidar sólo deja una clave vigente de más, y toda clave lleva TTL.
export interface CacheInvalidator {
  // No recibe fecha a propósito: la del evento no corresponde a ninguna que consulte un usuario.
  invalidateCourtSlots(clubId: number, courtId: number): Promise<void>;

  // La granularidad del caché de canchas es por club, no por cancha.
  invalidateClubCourts(clubId: number): Promise<void>;

  // Resuelve el placeId del club por índice inverso.
  invalidateClubStatic(clubId: number): Promise<void>;

  // Para `openhours`, que cambia la disponibilidad de todas las canchas del club.
  invalidateAllClubSlots(clubId: number): Promise<void>;
}

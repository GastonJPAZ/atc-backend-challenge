// Agregado por Iván Bazán: puerto de invalidación de caché (Fase 5).
//
// Los handlers de eventos podrían hablar directamente con CACHE_STORE, pero entonces cada uno
// tendría que armar sus claves y resolver los índices por su cuenta — y la lógica de "invalidar
// los slots de una cancha en todas sus fechas cacheadas" la necesitan TRES handlers distintos
// (booking_created, booking_cancelled y club_updated con openhours). Duplicarla es la forma
// exacta en que vuelve el bug que el módulo único de claves existe para evitar.
//
// Con este puerto los handlers expresan INTENCIONES ("invalidá los slots de esta cancha") y no
// mecánica de claves. Quedan de tres líneas, se testean con un doble trivial, y toda la lógica de
// resolución de índices vive en un solo lugar donde se la puede testear en serio.
export const CACHE_INVALIDATOR = 'CACHE_INVALIDATOR';

// Agregado por Iván Bazán: CONTRATO — ninguna implementación puede lanzar. Nunca.
//
// No es una preferencia de estilo, es una restricción del entorno donde corre. Estos métodos se
// invocan desde handlers del EventBus de Nest CQRS, que **no traga los rechazos de sus handlers**:
// una promesa rechazada ahí queda como unhandled rejection y Node (≥15) termina el proceso. Una
// implementación que propague un error de su backend de caché tumba la API entera.
//
// Es seguro absorberlos: no poder invalidar no corrompe datos, sólo deja una clave vigente más
// tiempo del ideal, y toda clave lleva TTL exactamente para ese caso.
export interface CacheInvalidator {
  // Invalida los slots de una cancha en TODAS las fechas que estén realmente cacheadas.
  // No recibe fecha a propósito: ver la sección 5.2 del roadmap, la fecha del evento no sirve.
  invalidateCourtSlots(clubId: number, courtId: number): Promise<void>;

  // Invalida la lista de canchas del club. La granularidad del caché es por club, no por cancha.
  invalidateClubCourts(clubId: number): Promise<void>;

  // Invalida el estático del club, resolviendo su placeId por índice inverso.
  invalidateClubStatic(clubId: number): Promise<void>;

  // Invalida los slots de todas las canchas del club (openhours cambia la disponibilidad entera).
  invalidateAllClubSlots(clubId: number): Promise<void>;
}

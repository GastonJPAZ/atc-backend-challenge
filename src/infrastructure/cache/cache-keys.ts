import * as moment from 'moment';

/**
 * Claves del cache, centralizadas para que el cliente que las escribe y los
 * handlers de eventos que las invalidan no se desincronicen.
 *
 * Cada dato guardado tiene además una copia "stale" con TTL largo, que se usa
 * como último recurso cuando la API mock está caída o nos rate limitea.
 */
export const STALE_PREFIX = 'stale:';

export const cacheKeys = {
  zones: () => 'zones',
  clubs: (placeId: string) => `clubs:${placeId}`,
  courts: (clubId: number) => `courts:${clubId}`,
  slots: (clubId: number, courtId: number, date: Date | string) =>
    `slots:${clubId}:${courtId}:${formatDate(date)}`,

  /** Todos los slots de una cancha, para cualquier fecha. */
  slotsByCourt: (clubId: number, courtId: number) =>
    `slots:${clubId}:${courtId}:*`,
  /** Todos los slots de un club, para cualquier cancha y fecha. */
  slotsByClub: (clubId: number) => `slots:${clubId}:*`,
  /** Todos los listados de clubes, sin importar la zona. */
  allClubs: () => 'clubs:*',

  /**
   * Índice inverso club -> zona.
   *
   * Los eventos traen el `clubId` pero no el `placeId`, y el listado de clubes
   * se cachea por zona. Sin este índice, un `club_updated` obligaría a
   * invalidar los listados de todas las zonas, y ese es el endpoint más caro
   * de la mock (3 segundos).
   */
  clubZone: (clubId: number) => `zone:${clubId}`,

  stale: (key: string) => `${STALE_PREFIX}${key}`,
};

function formatDate(date: Date | string): string {
  return typeof date === 'string' ? date : moment(date).format('YYYY-MM-DD');
}

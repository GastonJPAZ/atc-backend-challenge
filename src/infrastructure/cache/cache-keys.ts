import { toDateKey } from '../../shared/date/date-key';

// Agregado por Iván Bazán: ÚNICO constructor de claves del sistema — lo importan el decorator que
// las escribe, el invalidador que las borra y los tests. La causa raíz de casi todo bug de
// invalidación es que el que escribe la clave y el que la borra la arman por separado: cuando
// divergen, el `del` apunta a una clave inexistente, Redis no falla y no hay log. El síntoma
// aparece mucho después como disponibilidad desactualizada sin causa visible.

export const cacheKeys = {
  clubs: (placeId: string): string => `clubs:${placeId}`,
  courts: (clubId: number): string => `courts:${clubId}`,
  slots: (clubId: number, courtId: number, date: Date | string): string =>
    `slots:${clubId}:${courtId}:${toDateKey(date)}`,

  // Existen porque los eventos traen `clubId`/`courtId` pero los datos se cachean por otras
  // dimensiones. Sin ellos la invalidación no puede resolver QUÉ borrar sin recurrir a `SCAN`.

  // Supuesto verificado: un club pertenece a un solo placeId (los clubes de los dos placeId de
  // mock/data son disjuntos), así que guardar un único valor es seguro.
  clubPlace: (clubId: number): string => `idx:club-place:${clubId}`,
  courtIds: (clubId: number): string => `idx:court-ids:${clubId}`,
  slotDates: (clubId: number, courtId: number): string =>
    `idx:slot-dates:${clubId}:${courtId}`,
};

// Agregado por Iván Bazán: TODA clave lleva TTL, sin excepción. Los eventos son fire-and-forget —
// si nuestra API está caída el mock loguea el error y sigue, y ese evento se pierde para siempre.
export const cacheTtlSeconds = {
  // Los estáticos duran mucho más porque en el mock `club_updated` y `court_updated` sólo emiten
  // el evento sin mutar datos; la disponibilidad, en cambio, cambia con cada `booking_*`.
  clubs: 3600,
  courts: 3600,
  slots: 60,

  retention: 86_400,

  // Los índices tienen que sobrevivir a los datos que indexan: si `idx:slot-dates` venciera antes
  // que una clave `slots:` todavía presente, la invalidación perdería de vista esa fecha.
  index: 172_800,
};

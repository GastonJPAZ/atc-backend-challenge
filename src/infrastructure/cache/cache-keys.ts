import { toDateKey } from '../../shared/date/date-key';

// Agregado por Iván Bazán: ÚNICO constructor de claves de caché del sistema (sección 5.1 del
// roadmap). Nadie concatena strings de clave a mano — ni el decorator que las escribe, ni los
// handlers de eventos que las borran en la Fase 5, ni los tests que verifican qué se invalidó.
//
// Por qué importa tanto para algo tan simple: la causa raíz de casi todo bug de invalidación de
// caché es que el que ESCRIBE la clave y el que la BORRA la arman por separado. Cuando divergen,
// el `del` apunta a una clave que no existe. Redis no falla: borrar una clave inexistente es un
// no-op exitoso. No hay excepción, no hay log, y un test con store falso pasa perfecto porque
// escribe la clave esperada con el mismo error de tipeo. El síntoma aparece recién en el e2e,
// como disponibilidad desactualizada sin causa visible, tres fases más adelante.
//
// Los tests DEBEN construir las claves esperadas con este mismo módulo. Si las escriben a mano
// vuelve a existir el segundo constructor y el bug que esto previene.

export const cacheKeys = {
  // ---- Datos ----
  clubs: (placeId: string): string => `clubs:${placeId}`,
  courts: (clubId: number): string => `courts:${clubId}`,
  slots: (clubId: number, courtId: number, date: Date | string): string =>
    `slots:${clubId}:${courtId}:${toDateKey(date)}`,

  // ---- Índices ----
  // Existen porque los eventos traen `clubId`/`courtId`, pero los datos se cachean por otras
  // dimensiones. Sin ellos, la invalidación de la Fase 5 no puede resolver QUÉ borrar.

  // Los clubes se cachean por `placeId`, pero `club_updated` trae `clubId`. Este índice es el
  // único camino de vuelta. Supuesto verificado: un club pertenece a un solo placeId (los clubes
  // de los dos placeId de mock/data son disjuntos), así que guardar un único valor es seguro.
  clubPlace: (clubId: number): string => `idx:club-place:${clubId}`,

  // `club_updated` con `openhours` tiene que invalidar los slots de todas las canchas del club.
  // Si `courts:{clubId}` ya venció, sin este índice no se sabe qué canchas enumerar.
  courtIds: (clubId: number): string => `idx:court-ids:${clubId}`,

  // Qué fechas de esa cancha están REALMENTE en caché. Reemplaza la enumeración de `hoy … hoy+7`,
  // que no cubre fechas fuera de esa ventana — y el e2e provisto consulta 2022-08-19, justamente
  // fuera de ella. Ver hecho 3 de la sección 5.2 del roadmap.
  slotDates: (clubId: number, courtId: number): string =>
    `idx:slot-dates:${clubId}:${courtId}`,
};

// Agregado por Iván Bazán: política de TTL. TODA clave lleva TTL, sin excepción — los eventos son
// fire-and-forget (si nuestra API está caída el mock loguea el error y sigue, `mock/server.js:218`,
// y ese evento se pierde para siempre), así que el TTL es la última red de seguridad.
export const cacheTtlSeconds = {
  // ---- Frescura lógica: cuánto vale un valor sin volver a preguntar ----
  //
  // Estáticos: en el mock, `club_updated` y `court_updated` sólo emiten el evento, no mutan datos
  // (`mock/server.js:176-201`). Nombre, logo y atributos son estables ⇒ frescura larga.
  clubs: 3600,
  courts: 3600,

  // La disponibilidad sí muta con cada `booking_*`. La invalidación por eventos la mantiene al día;
  // esta frescura sólo acota el peor caso, cuando un evento se pierde.
  slots: 60,

  // ---- Retención física en Redis ----
  //
  // Agregado por Iván Bazán (Fase 4): un valor **vencido** ya no se borra, se conserva para poder
  // servirlo como stale si el upstream está caído. Ésta es la vida real de la clave en Redis; la
  // frescura de arriba es un dato lógico que viaja DENTRO del valor.
  //
  // Que sea de 24h puede parecer mucho, pero sólo se usa cuando el upstream no responde: ante esa
  // disyuntiva, el enunciado es explícito en que servir datos viejos es preferible a no responder.
  retention: 86_400,

  // Los índices tienen que sobrevivir a los datos que indexan. Con la retención de por medio, la
  // comparación ya no es contra la frescura sino contra la retención: si `idx:slot-dates` venciera
  // antes que una clave `slots:` todavía presente, la invalidación perdería de vista esa fecha.
  // El invariante está fijado por test.
  index: 172_800,
};

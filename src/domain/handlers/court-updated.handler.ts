import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: `court_updated` sólo puede traer `attributes` o `name`
// (mock/server.js:196), y ninguno de los dos afecta la disponibilidad. Por eso se invalida la
// lista de canchas del club y NO sus slots: tirar los slots obligaría a re-consultarlos al mock
// sin que su contenido haya cambiado, gastando presupuesto del rate limit a cambio de nada.
//
// Se invalida `courts:{clubId}` entero y no la cancha puntual porque la granularidad del caché de
// la Fase 3 es por club: la clave guarda el array completo, no una entrada por cancha.
@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  constructor(
    @Inject(CACHE_INVALIDATOR)
    private readonly invalidator: CacheInvalidator,
  ) {}

  async handle(event: CourtUpdatedEvent): Promise<void> {
    // Agregado por Iván Bazán: `fields` vacío es un caso REAL, no defensivo. El mock filtra con
    // `Math.random() > 0.5` (mock/server.js:196), así que `[]` llega seguido y significa
    // literalmente "no cambió ningún campo". Invalidar ahí tiraría caché válido.
    if (event.fields.length === 0) {
      return;
    }

    await this.invalidator.invalidateClubCourts(event.clubId);
  }
}

import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { CourtUpdatedEvent } from '../events/court-updated.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: `court_updated` sólo trae `attributes` o `name`, y ninguno afecta la
// disponibilidad: se invalida la lista de canchas y NO sus slots, que gastaría presupuesto del rate
// limit para recuperar lo mismo. Se invalida `courts:{clubId}` entero y no la cancha puntual porque
// la clave guarda el array completo.
@EventsHandler(CourtUpdatedEvent)
export class CourtUpdatedHandler implements IEventHandler<CourtUpdatedEvent> {
  constructor(
    @Inject(CACHE_INVALIDATOR)
    private readonly invalidator: CacheInvalidator,
  ) {}

  async handle(event: CourtUpdatedEvent): Promise<void> {
    // `fields` vacío es un caso REAL, no defensivo: el mock filtra con `Math.random() > 0.5`, así
    // que `[]` llega seguido y significa "no cambió nada". Invalidar ahí tiraría caché válido.
    if (event.fields.length === 0) {
      return;
    }

    await this.invalidator.invalidateClubCourts(event.clubId);
  }
}

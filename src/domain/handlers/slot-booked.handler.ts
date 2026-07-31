import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: una reserva cambia la disponibilidad de esa cancha ⇒ se invalidan sus
// slots. NO se toca el estático del club ni la lista de canchas: reservar no cambia el nombre ni
// los atributos de nada.
//
// Fijate que `event.slot` no se usa. Es deliberado y es el punto central de la sección 5.2 del
// roadmap: la fecha del slot del evento viene del dato crudo (2022-08-20) y nunca coincide con
// una fecha que un usuario consulte. Usarla borraría una clave inexistente y dejaría el caché
// real desactualizado hasta el TTL.
@EventsHandler(SlotBookedEvent)
export class SlotBookedHandler implements IEventHandler<SlotBookedEvent> {
  constructor(
    @Inject(CACHE_INVALIDATOR)
    private readonly invalidator: CacheInvalidator,
  ) {}

  async handle(event: SlotBookedEvent): Promise<void> {
    await this.invalidator.invalidateCourtSlots(event.clubId, event.courtId);
  }
}

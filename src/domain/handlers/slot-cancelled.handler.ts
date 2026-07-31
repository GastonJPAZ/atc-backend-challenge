import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: misma invalidación que la reserva — al caché no le importa en qué
// dirección cambió la disponibilidad, sólo que cambió. Son dos handlers y no uno porque son dos
// eventos de dominio distintos: unificarlos obligaría a un `if` sobre el tipo, que es justo lo que
// el despacho por evento de CQRS evita.
@EventsHandler(SlotAvailableEvent)
export class SlotAvailableHandler implements IEventHandler<SlotAvailableEvent> {
  constructor(
    @Inject(CACHE_INVALIDATOR)
    private readonly invalidator: CacheInvalidator,
  ) {}

  async handle(event: SlotAvailableEvent): Promise<void> {
    await this.invalidator.invalidateCourtSlots(event.clubId, event.courtId);
  }
}

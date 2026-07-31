import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotAvailableEvent } from '../events/slot-cancelled.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: una cancelación libera un slot, así que la disponibilidad cacheada de
// esa cancha quedó corta. Misma invalidación que la reserva — el caché no distingue en qué
// dirección cambió la disponibilidad, sólo que cambió.
//
// Son dos handlers y no uno porque son dos eventos de dominio distintos: unificarlos obligaría a
// un tipo unión y a un `if` sobre el tipo, que es exactamente lo que el despacho por evento de
// CQRS evita. La lógica compartida ya está factorizada en el invalidador.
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

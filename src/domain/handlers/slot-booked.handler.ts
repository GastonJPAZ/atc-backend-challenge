import { Inject } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { SlotBookedEvent } from '../events/slot-booked.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: una reserva cambia la disponibilidad de esa cancha, no el estático del
// club ni la lista de canchas. `event.slot` no se usa a propósito: su fecha viene del dato crudo
// (2022-08-20) y nunca coincide con una que consulte un usuario — ver el invalidador.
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

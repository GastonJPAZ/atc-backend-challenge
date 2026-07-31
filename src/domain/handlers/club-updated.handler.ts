import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: este handler ya existía y sólo logueaba; se extiende, no se duplica.
//
// Único evento con invalidación CONDICIONAL: `openhours` cambia qué slots existen, así que arrastra
// los de todas las canchas del club. Los demás campos son cosméticos y sólo afectan el estático —
// tirar los slots de un club entero por un cambio de logo no compraría nada.
@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(CACHE_INVALIDATOR)
    private readonly invalidator: CacheInvalidator,
  ) {}

  async handle(event: ClubUpdatedEvent): Promise<void> {
    // `fields` vacío es un caso real (el mock filtra con `Math.random() > 0.5`) ⇒ no-op explícito.
    if (event.fields.length === 0) {
      this.logger.debug(`Club ${event.clubId}: evento sin campos, no-op`);
      return;
    }

    await this.invalidator.invalidateClubStatic(event.clubId);

    if (event.fields.includes('openhours')) {
      await this.invalidator.invalidateAllClubSlots(event.clubId);
    }
  }
}

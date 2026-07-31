import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import {
  CACHE_INVALIDATOR,
  CacheInvalidator,
} from '../ports/cache-invalidator';

// Agregado por Iván Bazán: este handler ya existía y sólo logueaba; se EXTIENDE, no se duplica.
//
// Es el único evento con invalidación condicional: `openhours` cambia el horario de apertura del
// club y por lo tanto qué slots existen, así que arrastra los slots de TODAS sus canchas. Los
// otros campos posibles (`attributes`, `logo_url`, `background_url`) son cosméticos y sólo afectan
// el estático del club. Tirar los slots de un club entero por un cambio de logo costaría
// re-consultar todas sus canchas al mock a cambio de nada.
@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(CACHE_INVALIDATOR)
    private readonly invalidator: CacheInvalidator,
  ) {}

  async handle(event: ClubUpdatedEvent): Promise<void> {
    // Agregado por Iván Bazán: `fields` vacío es un caso real (mock/server.js:182 filtra con
    // `Math.random() > 0.5`) y significa que no cambió nada ⇒ no-op explícito.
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

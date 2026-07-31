import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { ClubUpdatedEvent } from '../events/club-updated.event';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache';

@EventsHandler(ClubUpdatedEvent)
export class ClubUpdatedHandler implements IEventHandler<ClubUpdatedEvent> {
  private readonly logger = new Logger(ClubUpdatedHandler.name);

  constructor(
    @Inject(AVAILABILITY_CACHE)
    private readonly availabilityCache: AvailabilityCache,
  ) {}

  async handle(event: ClubUpdatedEvent): Promise<void> {
    this.logger.log(
      `Club ${event.clubId} updated: ${
        event.fields.join(', ') || 'sin campos'
      }`,
    );

    // Los datos del club viajan dentro del listado de la zona, así que
    // cualquier cambio lo invalida.
    await this.availabilityCache.invalidateClub(event.clubId);

    // Pero solo `openhours` afecta la disponibilidad: si el club cambia su
    // horario de apertura, los turnos fuera del nuevo rango dejan de existir.
    // El resto de los campos (logo, background, attributes) no la tocan, y
    // borrar los slots por las dudas sería tirar cache a la basura de gusto.
    if (event.fields.includes('openhours')) {
      await this.availabilityCache.invalidateClubAvailability(event.clubId);
    }
  }
}

import { Inject, Logger } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';
import {
  FRESHNESS_REPORTER,
  FreshnessReporter,
} from '../ports/freshness-reporter';
import { mapWithConcurrency } from '../utils/concurrency';

/**
 * Tope de requests simultáneas contra el origen. Las llamadas no dependen
 * entre sí, así que van en paralelo, pero acotadas: la API mock limita a 60
 * requests por minuto y un burst sin control se come la cuota de una.
 */
const MAX_CONCURRENT_REQUESTS = 10;

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  private readonly logger = new Logger(GetAvailabilityHandler.name);

  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
    @Inject(FRESHNESS_REPORTER)
    private freshness: FreshnessReporter,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    // Si no se puede resolver ni el listado de clubes, no hay nada que
    // devolver: acá sí conviene fallar y no mentir con una lista vacía.
    const clubs = await this.alquilaTuCanchaClient.getClubs(query.placeId);

    const results = await mapWithConcurrency(
      clubs,
      MAX_CONCURRENT_REQUESTS,
      (club) => this.resolveClub(club, query.date),
    );

    // De acá para abajo se degrada en vez de fallar: mejor devolver seis de
    // siete clubes que una pantalla de error por uno que no respondió.
    return results.filter(
      (club): club is ClubWithAvailability => club !== undefined,
    );
  }

  private async resolveClub(
    club: { id: number },
    date: Date,
  ): Promise<ClubWithAvailability | undefined> {
    try {
      const courts = await this.alquilaTuCanchaClient.getCourts(club.id);

      const courts_with_availability = await mapWithConcurrency(
        courts,
        MAX_CONCURRENT_REQUESTS,
        (court) => this.resolveCourt(club.id, court, date),
      );

      return {
        ...club,
        courts: courts_with_availability.filter(
          (court): court is ClubWithAvailability['courts'][number] =>
            court !== undefined,
        ),
      };
    } catch (err) {
      this.freshness.reportPartial();
      this.logger.warn(
        `No se pudo resolver el club ${
          club.id
        }, queda afuera de la respuesta: ${(err as Error).message}`,
      );
      return undefined;
    }
  }

  private async resolveCourt(
    clubId: number,
    court: { id: number },
    date: Date,
  ): Promise<ClubWithAvailability['courts'][number] | undefined> {
    try {
      return {
        ...court,
        available: await this.alquilaTuCanchaClient.getAvailableSlots(
          clubId,
          court.id,
          date,
        ),
      };
    } catch (err) {
      this.freshness.reportPartial();
      // Se omite la cancha en lugar de devolverla con `available: []`:
      // no sabemos si no tiene turnos o si no pudimos averiguarlo, y decir
      // "no hay turnos" cuando no sabemos es peor que no mostrarla.
      this.logger.warn(
        `No se pudo resolver la cancha ${
          court.id
        } del club ${clubId}, queda afuera de la respuesta: ${
          (err as Error).message
        }`,
      );
      return undefined;
    }
  }
}

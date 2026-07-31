import { Inject } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { createLimiter } from '../../shared/concurrency/limiter';
import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../commands/get-availaiblity.query';
import { Slot } from '../model/slot';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  AlquilaTuCanchaClient,
} from '../ports/aquila-tu-cancha.client';

// Agregado por Iván Bazán: tope de requests en vuelo por búsqueda. Con el fan-out medido
// (1 clubs + 7 courts + 16 slots = 24) un valor de 8 baja la latencia en frío de ~18s a ~5s sin
// abrir las 24 conexiones de golpe.
export const MAX_CONCURRENT_REQUESTS = 8;

@QueryHandler(GetAvailabilityQuery)
export class GetAvailabilityHandler
  implements IQueryHandler<GetAvailabilityQuery>
{
  constructor(
    @Inject(ALQUILA_TU_CANCHA_CLIENT)
    private alquilaTuCanchaClient: AlquilaTuCanchaClient,
  ) {}

  async execute(query: GetAvailabilityQuery): Promise<ClubWithAvailability[]> {
    // Agregado por Iván Bazán: el limiter se crea POR BÚSQUEDA, no por instancia del handler. El
    // handler es singleton en Nest, así que uno compartido pondría a las búsquedas de distintos
    // usuarios a hacer cola entre sí (head-of-line blocking). Acá se acota la FORMA de una
    // búsqueda; el consumo agregado del upstream lo acota el token bucket del client.
    const limit = createLimiter(MAX_CONCURRENT_REQUESTS);

    const clubs = await this.alquilaTuCanchaClient.getClubs(query.placeId);

    const courtsByClub = await Promise.all(
      clubs.map((club) =>
        limit(() => this.alquilaTuCanchaClient.getCourts(club.id)),
      ),
    );

    // ETAPA 2 — todos los slots en paralelo, aplanados en una sola tanda.
    //
    // Las dos etapas están separadas a propósito, en vez de anidar `limit()` dentro de `limit()`:
    // anidar sobre un semáforo compartido es un deadlock esperando a pasar. Si cada club retiene un
    // permiso mientras espera los de sus canchas, y los clubes llegan a ocupar los 8, no queda
    // ninguno libre y nadie avanza. Con dos etapas nadie retiene un permiso mientras espera otro, y
    // la propiedad es estructural: no depende del valor del límite.
    const pairs: Array<{ clubIndex: number; courtIndex: number }> = [];
    courtsByClub.forEach((courts, clubIndex) => {
      courts.forEach((_, courtIndex) => pairs.push({ clubIndex, courtIndex }));
    });

    const slotsByPair = await Promise.all(
      pairs.map(({ clubIndex, courtIndex }) =>
        limit(() =>
          this.alquilaTuCanchaClient.getAvailableSlots(
            clubs[clubIndex].id,
            courtsByClub[clubIndex][courtIndex].id,
            query.date,
          ),
        ),
      ),
    );

    const slotsByClubAndCourt: Slot[][][] = courtsByClub.map(
      (courts) => new Array<Slot[]>(courts.length),
    );
    pairs.forEach(({ clubIndex, courtIndex }, pairIndex) => {
      slotsByClubAndCourt[clubIndex][courtIndex] = slotsByPair[pairIndex];
    });

    return clubs.map((club, clubIndex) => ({
      ...club,
      courts: courtsByClub[clubIndex].map((court, courtIndex) => ({
        ...court,
        available: slotsByClubAndCourt[clubIndex][courtIndex],
      })),
    }));
  }
}

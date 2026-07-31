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
// abrir las 24 conexiones de golpe. Se exporta para que los tests midan contra la constante real
// en vez de repetir el número a mano y quedar desincronizados si cambia.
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
    // Agregado por Iván Bazán: el limiter se crea POR BÚSQUEDA, no por instancia del handler.
    // El handler es singleton en Nest: un limiter compartido pondría a las búsquedas de distintos
    // usuarios a hacer cola entre sí (head-of-line blocking) y arruinaría el p95 bajo concurrencia.
    // Acotar el consumo global del upstream es responsabilidad del rate limiter de la Fase 4, que
    // vive en la capa del client — que es donde se conoce el límite real de 60/min. Acá se acota
    // la FORMA de una búsqueda; allá, el consumo agregado.
    const limit = createLimiter(MAX_CONCURRENT_REQUESTS);

    const clubs = await this.alquilaTuCanchaClient.getClubs(query.placeId);

    // Agregado por Iván Bazán: ETAPA 1 — todas las canchas en paralelo.
    // `Promise.all` preserva el orden de entrada por especificación, así que `courtsByClub[i]`
    // siempre corresponde a `clubs[i]` sin importar en qué orden respondan las llamadas. Eso es lo
    // que mantiene intacto el contrato de salida frente al oráculo `/test`.
    const courtsByClub = await Promise.all(
      clubs.map((club) =>
        limit(() => this.alquilaTuCanchaClient.getCourts(club.id)),
      ),
    );

    // Agregado por Iván Bazán: ETAPA 2 — todos los slots en paralelo, aplanados en una sola tanda.
    //
    // Las dos etapas están separadas a propósito, en vez de anidar `limit()` dentro de `limit()`.
    // Anidar sobre un semáforo compartido es un deadlock esperando a pasar: si cada club retiene
    // un permiso mientras espera los permisos de sus canchas, y los clubes llegan a ocupar los 8,
    // no queda ninguno libre para las canchas y nadie avanza. El bug aparece recién cuando la
    // cantidad de clubes alcanza el límite, así que pasa los tests chicos y explota en producción.
    // Con dos etapas secuenciales nadie retiene un permiso mientras espera otro, y la propiedad
    // es estructural: no depende de qué valor tenga el límite.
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

    // Agregado por Iván Bazán: reensamblado por índice. `pairs` y `slotsByPair` quedan alineados
    // posicionalmente, así que se reconstruye la estructura anidada sin depender del orden de
    // resolución de las promesas.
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

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AtcUpstreamError } from '../../domain/errors/atc-upstream.error';
import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CircuitBreaker } from '../../shared/resilience/circuit-breaker';
import { retry } from '../../shared/resilience/retry';
import { TokenBucket } from '../../shared/resilience/token-bucket';

export const ATC_HTTP_CLIENT = 'ATC_HTTP_CLIENT';

// Agregado por Iván Bazán: un token bucket con ráfaga B y reposición R consume como máximo `B + R`
// en cualquier ventana de 60s, así que hace falta `B + R ≤ 60`. B = 24 es exactamente el fan-out de
// una búsqueda en frío, así que una búsqueda aislada no se ralentiza; con R = 30 quedan 6 requests
// de margen. El margen importa porque por el Bug B del mock un 429 quema presupuesto para siempre.
const RAFAGA_POR_DEFECTO = 24;
const POR_MINUTO_POR_DEFECTO = 30;

const REINTENTOS_POR_DEFECTO = 3;
const BASE_BACKOFF_MS = 200;
const TOPE_BACKOFF_MS = 5_000;

const UMBRAL_FALLOS_POR_DEFECTO = 5;

// Agregado por Iván Bazán: el enfriamiento tiene que ser bastante mayor que el timeout HTTP (8s),
// porque la sonda que reabre el circuito la paga un usuario real que espera ese timeout completo.
// Medido: con 10s casi la mitad de las búsquedas cargaba ese costo; con 30s, menos de un tercio.
const ENFRIAMIENTO_MS_POR_DEFECTO = 30_000;

// Agregado por Iván Bazán: decorator de resiliencia. Vive entre el caché y el HTTP, así que sólo
// raciona el tráfico que el caché no pudo resolver — que es justo el que hay que racionar.
//
// El orden `retry( breaker( limiter( request ) ) )` no es arbitrario. El limiter va en el centro
// para que CADA intento pague su token; al revés, una tormenta de reintentos esquivaría el límite
// justo cuando el upstream está peor. Y el breaker va ADENTRO del retry, no afuera: con el breaker
// afuera su chequeo ocurre una sola vez por operación, así que las 24 llamadas del fan-out lo
// atraviesan en el mismo instante con el circuito todavía cerrado. Medido con el mock caído: 48s
// por búsqueda con el breaker afuera contra 13s con el breaker adentro.
@Injectable()
export class ResilientAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private readonly logger = new Logger(ResilientAlquilaTuCanchaClient.name);
  private readonly bucket: TokenBucket;
  private readonly breaker: CircuitBreaker;
  private readonly maxIntentos: number;
  private readonly baseBackoffMs: number;
  private readonly topeBackoffMs: number;

  constructor(
    @Inject(ATC_HTTP_CLIENT)
    private readonly upstream: AlquilaTuCanchaClient,
    config: ConfigService,
  ) {
    const numero = (clave: string, porDefecto: number) =>
      Number(config.get<string | number>(clave, porDefecto));

    this.bucket = new TokenBucket({
      capacity: numero('ATC_RATE_BURST', RAFAGA_POR_DEFECTO),
      refillPerMinute: numero('ATC_RATE_PER_MINUTE', POR_MINUTO_POR_DEFECTO),
    });

    this.breaker = new CircuitBreaker({
      failureThreshold: numero(
        'ATC_BREAKER_THRESHOLD',
        UMBRAL_FALLOS_POR_DEFECTO,
      ),
      cooldownMs: numero(
        'ATC_BREAKER_COOLDOWN_MS',
        ENFRIAMIENTO_MS_POR_DEFECTO,
      ),
      onStateChange: (estado) =>
        this.logger.warn(`Circuito hacia el upstream: ${estado}`),
    });

    this.maxIntentos = numero('ATC_RETRY_MAX_ATTEMPTS', REINTENTOS_POR_DEFECTO);
    this.baseBackoffMs = numero('ATC_RETRY_BASE_DELAY_MS', BASE_BACKOFF_MS);
    this.topeBackoffMs = numero('ATC_RETRY_MAX_DELAY_MS', TOPE_BACKOFF_MS);
  }

  async getClubs(placeId: string): Promise<Club[]> {
    return this.protegido('getClubs', () => this.upstream.getClubs(placeId));
  }

  async getCourts(clubId: number): Promise<Court[]> {
    return this.protegido('getCourts', () => this.upstream.getCourts(clubId));
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.protegido('getAvailableSlots', () =>
      this.upstream.getAvailableSlots(clubId, courtId, date),
    );
  }

  private protegido<T>(operacion: string, tarea: () => Promise<T>): Promise<T> {
    return retry(
      () =>
        this.breaker.execute(async () => {
          await this.bucket.acquire();
          return tarea();
        }),
      {
        maxAttempts: this.maxIntentos,
        baseDelayMs: this.baseBackoffMs,
        maxDelayMs: this.topeBackoffMs,
        isRetryable: esTransitorio,
        onRetry: (intento, esperaMs, error) =>
          this.logger.warn(
            `${operacion}: reintento ${intento} en ${esperaMs}ms tras ${messageOf(
              error,
            )}`,
          ),
      },
    );
  }
}

// Agregado por Iván Bazán: sólo se reintenta lo que puede salir distinto — red, timeouts, 429 y
// 5xx. Un 4xx determinista no: la respuesta no va a cambiar y cada intento cuesta un token que por
// el Bug B del mock no se recupera.
export function esTransitorio(error: unknown): boolean {
  if (!(error instanceof AtcUpstreamError)) {
    return false;
  }
  if (error.status === undefined) {
    return true;
  }
  return error.status === 429 || error.status >= 500;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

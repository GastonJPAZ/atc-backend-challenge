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

// Agregado por Iván Bazán: token del client HTTP puro, el eslabón más interno de la cadena.
export const ATC_HTTP_CLIENT = 'ATC_HTTP_CLIENT';

// Agregado por Iván Bazán: aritmética del rate limit, que es lo que fija estos dos números.
//
// El mock permite 60 requests por ventana móvil de 60s. Un token bucket con ráfaga B y reposición
// R por minuto consume, como máximo en cualquier ventana de 60s, `B + R`. Para no pasarse nunca
// hace falta `B + R ≤ 60`.
//
// Se eligió B = 24 porque es exactamente el fan-out de UNA búsqueda en frío (1 clubs + 7 courts +
// 16 slots): así una búsqueda fría aislada no se ralentiza ni un milisegundo respecto de hoy.
// Con R = 30 queda `24 + 30 = 54`, seis requests de margen bajo el límite.
//
// Ese margen no es paranoia: por el Bug B del mock (`server.js:16-29`) un 429 consume presupuesto
// de forma PERMANENTE, así que pasarse una vez degrada el upstream hasta que se lo reinicie.
const RAFAGA_POR_DEFECTO = 24;
const POR_MINUTO_POR_DEFECTO = 30;

const REINTENTOS_POR_DEFECTO = 3;
const BASE_BACKOFF_MS = 200;
const TOPE_BACKOFF_MS = 5_000;

// Con el fan-out de 24 requests en paralelo, un umbral de 5 significa que ante un upstream caído
// las primeras 5 fallan de verdad y las 19 restantes cortan al instante, sin gastar tokens ni
// ocupar slots de concurrencia esperando timeouts.
const UMBRAL_FALLOS_POR_DEFECTO = 5;

// Agregado por Iván Bazán: el enfriamiento tiene que ser bastante mayor que el timeout HTTP (8s),
// y la razón se midió. Cumplido el enfriamiento, el circuito deja pasar UNA sonda — y esa sonda la
// paga un usuario real, que espera el timeout completo antes de recibir su respuesta stale. Con un
// enfriamiento de 10s y una sonda de 8s, casi la mitad de las búsquedas cargaba con ese costo.
// Con 30s la proporción baja a menos de un tercio, y el resto se sirve en milisegundos.
const ENFRIAMIENTO_MS_POR_DEFECTO = 30_000;

// Agregado por Iván Bazán: decorator de resiliencia (Fase 4). Se ubica entre el caché y el client
// HTTP, así que sólo ve el tráfico que el caché no pudo resolver — que es exactamente el tráfico
// que hay que racionar.
//
// El orden de composición es `retry( breaker( limiter( request ) ) )`, y no es arbitrario: el orden
// intuitivo `breaker( retry( ... ) )` se probó y se descartó por un defecto medido.
//
//   - El limiter va en el centro para que CADA intento pague su token. Al revés, una tormenta de
//     reintentos esquivaría el límite justo cuando el upstream está peor.
//
//   - El breaker va ENTRE el retry y el limiter, no afuera de todo. Con el breaker afuera, su
//     chequeo ocurre una sola vez por operación: las 24 llamadas de un fan-out lo atraviesan en el
//     mismo instante, todas con el circuito todavía cerrado, y ninguna se beneficia del corte. Con
//     el mock caído eso se midió en 48 s para una búsqueda (16 claves × 3 intentos = 48 tokens a
//     0,5 tokens/s). Con el breaker adentro, el chequeo ocurre por INTENTO: apenas se alcanza el
//     umbral, el resto corta al instante y sin gastar tokens.
//
//   - `CircuitOpenError` no es transitorio (ver `esTransitorio`), así que el retry no lo reintenta:
//     corta la operación de inmediato y el caché de arriba pasa a servir stale.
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
    // Configurables para que los tests puedan ponerlos en 0 y verificar el comportamiento del
    // retry sin esperar tiempo real.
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

// Agregado por Iván Bazán: qué se reintenta y qué no.
//
// Se reintenta lo que puede salir distinto: fallos de red y timeouts (sin status), 429 y 5xx.
// NO se reintenta un 4xx determinista: la respuesta no va a cambiar y cada intento cuesta un token
// del presupuesto del mock, que por el Bug B no se recupera.
//
// Un error que ni siquiera es AtcUpstreamError no se reintenta: si no vino del client HTTP, no hay
// base para suponer que sea transitorio.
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

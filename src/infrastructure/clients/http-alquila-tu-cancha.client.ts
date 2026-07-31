import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { Zone } from '../../domain/model/zone';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { RequestContext } from '../context/request-context';
import { CircuitBreaker } from '../resilience/circuit-breaker';
import { RateLimiter } from '../resilience/rate-limiter';
import { retry, RetryOptions } from '../resilience/retry';

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private readonly logger = new Logger(HTTPAlquilaTuCanchaClient.name);
  private base_url: string;
  private timeout: number;
  private readonly breaker: CircuitBreaker;
  private readonly limiter: RateLimiter;
  private readonly retryOptions: RetryOptions;

  constructor(
    private httpService: HttpService,
    private readonly context: RequestContext,
    config: ConfigService,
  ) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');

    // El endpoint más lento de la mock tarda 3 segundos, así que el timeout
    // tiene que dejarle margen. Sin timeout, una mock colgada deja requests
    // esperando para siempre.
    this.timeout = config.get<number>('ATC_TIMEOUT_MS', 10_000);

    this.breaker = new CircuitBreaker('la API de ATC', {
      failureThreshold: config.get<number>('ATC_CIRCUIT_THRESHOLD', 5),
      openMs: config.get<number>('ATC_CIRCUIT_OPEN_MS', 15_000),
      // Quedarnos sin cuota es una decisión nuestra, no una falla de la mock:
      // no corresponde abrir el circuito por eso.
      isServiceFailure: (err) =>
        (err as Error)?.name !== 'RateLimitExceededError',
    });

    // Un poco por debajo del límite real de la mock (60/min), para dejar aire
    // a los reintentos y a otras instancias.
    this.limiter = new RateLimiter({
      limit: config.get<number>('ATC_REQUESTS_PER_MINUTE', 55),
      windowMs: 60_000,
      maxWaitMs: config.get<number>('ATC_RATE_LIMIT_MAX_WAIT_MS', 20_000),
      backgroundRatio: config.get<number>('ATC_BACKGROUND_RATIO', 0.6),
    });

    this.retryOptions = {
      attempts: config.get<number>('ATC_RETRY_ATTEMPTS', 3),
      baseDelayMs: 300,
      rateLimitDelayMs: 2_000,
      onRetry: (attempt, delayMs, err) =>
        this.logger.warn(
          `Reintento ${attempt} en ${delayMs}ms: ${describe(err)}`,
        ),
    };
  }

  getZones(): Promise<Zone[]> {
    return this.request('/zones');
  }

  async getClubs(placeId: string): Promise<Club[]> {
    return this.request('clubs', { placeId });
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.request(`/clubs/${clubId}/courts`);
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.request(`/clubs/${clubId}/courts/${courtId}/slots`, {
      date: moment(date).format('YYYY-MM-DD'),
    });
  }

  /**
   * Toda salida a la mock pasa por acá, en este orden:
   *
   *   1. Circuit breaker: si el servicio viene fallando, corta al instante sin
   *      tocar la red.
   *   2. Reintentos con backoff para los errores transitorios.
   *   3. Rate limiter: espera turno para no pasarse del presupuesto de
   *      requests por minuto.
   *
   * El limitador va adentro de los reintentos a propósito: cada reintento es
   * una request nueva y también tiene que pedir cuota.
   */
  private request<T>(
    path: string,
    params?: Record<string, string>,
  ): Promise<T> {
    return this.breaker.execute(() =>
      retry(async () => {
        // El precalentado pide cuota con menor prioridad que un usuario.
        await this.limiter.acquire(this.context.priority);

        return this.httpService.axiosRef
          .get<T>(path, {
            baseURL: this.base_url,
            params,
            timeout: this.timeout,
          })
          .then((res) => res.data);
      }, this.retryOptions),
    );
  }
}

function describe(err: unknown): string {
  const status = (err as { response?: { status?: number } })?.response?.status;
  const message = (err as Error)?.message ?? String(err);
  return status ? `HTTP ${status}` : message;
}

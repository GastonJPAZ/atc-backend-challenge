import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AxiosRequestConfig } from 'axios';

import { AtcUpstreamError } from '../../domain/errors/atc-upstream.error';
import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { toDateKey } from '../../shared/date/date-key';

// Agregado por Iván Bazán: el original no tenía timeout, así que un mock que no responde dejaba la
// conexión colgada indefinidamente. 8s ≈ 2.6× el endpoint más lento conocido (/clubs tarda 3s de
// forma determinista): menos convertiría lentitud normal en errores.
const DEFAULT_TIMEOUT_MS = 8000;

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private base_url: string;
  private timeout_ms: number;
  private readonly logger = new Logger(HTTPAlquilaTuCanchaClient.name);

  constructor(private httpService: HttpService, config: ConfigService) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
    this.timeout_ms = Number(
      config.get<string | number>('ATC_HTTP_TIMEOUT_MS', DEFAULT_TIMEOUT_MS),
    );
  }

  async getClubs(placeId: string): Promise<Club[]> {
    // Agregado por Iván Bazán: asimetría deliberada — acá NO se traduce 404 a vacío, porque
    // `/clubs` devuelve 200 con `[]` para un placeId inexistente (mock/data/index.js:68 usa
    // `|| []`). Un 404 sería una anomalía real y enmascararla escondería el problema.
    return this.request<Club[]>('getClubs', 'clubs', { params: { placeId } });
  }

  async getCourts(clubId: number): Promise<Court[]> {
    return this.requestOrEmpty<Court>('getCourts', `/clubs/${clubId}/courts`);
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.requestOrEmpty<Slot>(
      'getAvailableSlots',
      `/clubs/${clubId}/courts/${courtId}/slots`,
      { params: { date: toDateKey(date) } },
    );
  }

  // Agregado por Iván Bazán: el mock responde 404 cuando un club no tiene canchas o una cancha no
  // tiene slots libres. Para el dominio eso es una lista vacía, no un fallo: con el código original
  // ese 404 tumbaba la búsqueda entera con un 500.
  private async requestOrEmpty<T>(
    operation: string,
    url: string,
    config: AxiosRequestConfig = {},
  ): Promise<T[]> {
    try {
      return await this.request<T[]>(operation, url, config);
    } catch (error) {
      if (error instanceof AtcUpstreamError && error.status === 404) {
        this.logger.debug(`${operation}: 404 del upstream, se devuelve []`);
        return [];
      }
      throw error;
    }
  }

  // Agregado por Iván Bazán: único punto de salida HTTP. Aplica el timeout y convierte todo fallo
  // de axios en un error de dominio: el original dejaba escapar el AxiosError crudo hacia el
  // dominio, que es un detalle de infraestructura cruzando la frontera.
  private async request<T>(
    operation: string,
    url: string,
    config: AxiosRequestConfig = {},
  ): Promise<T> {
    try {
      const response = await this.httpService.axiosRef.get<T>(url, {
        baseURL: this.base_url,
        timeout: this.timeout_ms,
        ...config,
      });
      return response.data;
    } catch (error) {
      throw new AtcUpstreamError(operation, error, statusOf(error));
    }
  }
}

function statusOf(error: unknown): number | undefined {
  const status = (error as { response?: { status?: unknown } })?.response
    ?.status;
  return typeof status === 'number' ? status : undefined;
}

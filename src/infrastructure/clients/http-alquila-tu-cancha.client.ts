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

// Agregado por Iván Bazán: 8s de timeout por request. /clubs tarda 3s de forma determinista
// (mock/server.js:48), así que un presupuesto de 4s convertiría lentitud normal en errores —
// justo lo contrario del objetivo de esta fase. 8s ≈ 2.6× el endpoint más lento conocido.
const DEFAULT_TIMEOUT_MS = 8000;

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private base_url: string;
  // Agregado por Iván Bazán: timeout por request, configurable por entorno
  private timeout_ms: number;
  private readonly logger = new Logger(HTTPAlquilaTuCanchaClient.name);

  constructor(private httpService: HttpService, config: ConfigService) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
    this.timeout_ms = Number(
      config.get<string | number>('ATC_HTTP_TIMEOUT_MS', DEFAULT_TIMEOUT_MS),
    );
  }

  async getClubs(placeId: string): Promise<Club[]> {
    // Agregado por Iván Bazán: /clubs nunca devuelve 404 (mock/data/index.js:68 usa `|| []`),
    // así que acá NO se traduce 404 a vacío: sería enmascarar una anomalía real.
    return this.request<Club[]>('getClubs', 'clubs', { params: { placeId } });
  }

  async getCourts(clubId: number): Promise<Court[]> {
    // Agregado por Iván Bazán: el mock responde 404 cuando el club no tiene canchas
    // (mock/server.js:88-90); para el dominio eso es una lista vacía, no un fallo.
    return this.requestOrEmpty<Court>('getCourts', `/clubs/${clubId}/courts`);
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    // Agregado por Iván Bazán: el mock responde 404 cuando no quedan slots libres
    // (mock/server.js:138-140). Antes esto tumbaba la búsqueda entera con un 500.
    return this.requestOrEmpty<Slot>(
      'getAvailableSlots',
      `/clubs/${clubId}/courts/${courtId}/slots`,
      // Agregado por Iván Bazán: misma función que arma el segmento de fecha de la clave de caché.
      // Que sean la misma es lo que garantiza que el caché no consulte una fecha distinta a la que
      // pidió el usuario (ver shared/date/date-key.ts).
      { params: { date: toDateKey(date) } },
    );
  }

  // Agregado por Iván Bazán: ejecuta la request traduciendo 404 a lista vacía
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

  // Agregado por Iván Bazán: único punto de salida HTTP — aplica timeout y convierte
  // cualquier fallo de axios en AtcUpstreamError para no filtrar detalles de infraestructura.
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

// Agregado por Iván Bazán: extrae el status HTTP sin depender de axios.isAxiosError,
// que no reconoce los errores serializados que atraviesan capas.
function statusOf(error: unknown): number | undefined {
  const status = (error as { response?: { status?: unknown } })?.response
    ?.status;
  return typeof status === 'number' ? status : undefined;
}

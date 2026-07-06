import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club, Zone } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { RateLimiter } from '../rate-limiter';

// Máximo de req/min al mock por defecto (bajo el límite real de 60).
const DEFAULT_MAX_REQUESTS_PER_MINUTE = 50;

const MINUTE_IN_MS = 60 * 1000;

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private base_url: string;
  // Limita todas las llamadas salientes al mock.
  private readonly rateLimiter: RateLimiter;

  constructor(private httpService: HttpService, config: ConfigService) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
    const maxRequestsPerMinute = config.get<number>(
      'ATC_MAX_REQUESTS_PER_MINUTE',
      DEFAULT_MAX_REQUESTS_PER_MINUTE,
    );
    this.rateLimiter = new RateLimiter(MINUTE_IN_MS / maxRequestsPerMinute);
  }

  async getZones(): Promise<Zone[]> {
    await this.rateLimiter.acquire();
    return this.httpService.axiosRef
      .get('zones', {
        baseURL: this.base_url,
      })
      .then((res) => res.data);
  }

  async getClubs(placeId: string): Promise<Club[]> {
    await this.rateLimiter.acquire();
    return this.httpService.axiosRef
      .get('clubs', {
        baseURL: this.base_url,
        params: { placeId },
      })
      .then((res) => res.data);
  }

  async getCourts(clubId: number): Promise<Court[]> {
    await this.rateLimiter.acquire();
    return this.httpService.axiosRef
      .get(`/clubs/${clubId}/courts`, {
        baseURL: this.base_url,
      })
      .then((res) => res.data);
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    await this.rateLimiter.acquire();
    return this.httpService.axiosRef
      .get(`/clubs/${clubId}/courts/${courtId}/slots`, {
        baseURL: this.base_url,
        params: { date: moment(date).format('YYYY-MM-DD') },
      })
      .then((res) => res.data);
  }
}

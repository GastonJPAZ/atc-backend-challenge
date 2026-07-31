import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { UpstreamRequestLimiter } from './upstream-request-limiter';

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private readonly baseUrl: string;
  private readonly timeout: number;

  constructor(
    private readonly httpService: HttpService,
    config: ConfigService,
    private readonly limiter: UpstreamRequestLimiter,
  ) {
    this.baseUrl = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
    this.timeout = Number(config.get('ATC_TIMEOUT_MS', 5000));
  }

  async getClubs(placeId: string): Promise<Club[]> {
    return this.limiter.schedule(() =>
      this.httpService.axiosRef
        .get('clubs', {
          baseURL: this.baseUrl,
          params: { placeId },
          timeout: this.timeout,
        })
        .then((res) => res.data),
    );
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.limiter.schedule(() =>
      this.httpService.axiosRef
        .get(`/clubs/${clubId}/courts`, {
          baseURL: this.baseUrl,
          timeout: this.timeout,
        })
        .then((res) => res.data)
        .catch((error) =>
          this.isNotFound(error) ? [] : Promise.reject(error),
        ),
    );
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.limiter.schedule(() =>
      this.httpService.axiosRef
        .get(`/clubs/${clubId}/courts/${courtId}/slots`, {
          baseURL: this.baseUrl,
          params: { date: moment(date).format('YYYY-MM-DD') },
          timeout: this.timeout,
        })
        .then((res) => res.data)
        .catch((error) =>
          this.isNotFound(error) ? [] : Promise.reject(error),
        ),
    );
  }

  private isNotFound(error: unknown): boolean {
    return (
      (error as { response?: { status?: number } }).response?.status === 404
    );
  }
}

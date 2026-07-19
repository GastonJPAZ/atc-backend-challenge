import { HttpService } from '@nestjs/axios';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AxiosError } from 'axios';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import {
  CIRCUIT_BREAKER,
  CircuitBreaker,
} from '../../domain/ports/circuit-breaker';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { RATE_LIMITER, RateLimiter } from '../../domain/ports/rate-limiter';

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private base_url: string;

  constructor(
    private httpService: HttpService,
    config: ConfigService,
    @Inject(RATE_LIMITER) private rateLimiter: RateLimiter,
    @Inject(CIRCUIT_BREAKER) private circuitBreaker: CircuitBreaker,
  ) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
  }

  async getClubs(placeId: string): Promise<Club[]> {
    return this.executeRequest(() =>
      this.httpService.axiosRef
        .get('clubs', { baseURL: this.base_url, params: { placeId } })
        .then((res) => res.data),
    );
  }

  async getCourts(clubId: number): Promise<Court[]> {
    return this.executeRequest(() =>
      this.httpService.axiosRef
        .get(`/clubs/${clubId}/courts`, { baseURL: this.base_url })
        .then((res) => res.data),
    );
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.executeRequest(async () => {
      try {
        const response = await this.httpService.axiosRef.get(
          `/clubs/${clubId}/courts/${courtId}/slots`,
          {
            baseURL: this.base_url,
            params: { date: moment(date).format('YYYY-MM-DD') },
          },
        );
        return response.data;
      } catch (error) {
        if ((error as AxiosError).response?.status === HttpStatus.NOT_FOUND)
          return [];
        throw error;
      }
    });
  }

  private executeRequest<T>(request: () => Promise<T>): Promise<T> {
    return this.circuitBreaker.execute(async () => {
      await this.rateLimiter.acquire();
      return request();
    });
  }
}

import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private base_url: string;
  constructor(private httpService: HttpService, config: ConfigService) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
  }

  async getClubs(placeId: string, signal?: AbortSignal): Promise<Club[]> {
    return this.httpService.axiosRef
      .get('clubs', {
        baseURL: this.base_url,
        params: { placeId },
        signal,
      })
      .then((res) => res.data)
      .catch((error) => this.emptyOn404<Club>(error));
  }

  getCourts(clubId: number, signal?: AbortSignal): Promise<Court[]> {
    return this.httpService.axiosRef
      .get(`/clubs/${clubId}/courts`, {
        baseURL: this.base_url,
        signal,
      })
      .then((res) => res.data)
      .catch((error) => this.emptyOn404<Court>(error));
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    signal?: AbortSignal,
  ): Promise<Slot[]> {
    return this.httpService.axiosRef
      .get(`/clubs/${clubId}/courts/${courtId}/slots`, {
        baseURL: this.base_url,
        params: { date: moment(date).format('YYYY-MM-DD') },
        signal,
      })
      .then((res) => res.data)
      .catch((error) => this.emptyOn404<Slot>(error));
  }

  private emptyOn404<T>(error: unknown): T[] {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (status === 404) {
      return [];
    }
    throw error;
  }
}

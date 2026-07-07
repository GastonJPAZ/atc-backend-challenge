import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { Zone } from '../../domain/model/zone';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private base_url: string;
  private timeout_ms: number;

  constructor(private httpService: HttpService, config: ConfigService) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
    this.timeout_ms = parseInt(config.get('ATC_HTTP_TIMEOUT_MS', '10000'), 10);
  }

  getZones(): Promise<Zone[]> {
    return this.getList<Zone>('zones');
  }

  getClubs(placeId: string): Promise<Club[]> {
    return this.getList<Club>('clubs', { placeId });
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.getList<Court>(`/clubs/${clubId}/courts`);
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.getList<Slot>(`/clubs/${clubId}/courts/${courtId}/slots`, {
      date: moment(date).format('YYYY-MM-DD'),
    });
  }

  private async getList<T>(
    url: string,
    params?: Record<string, string>,
  ): Promise<T[]> {
    try {
      const res = await this.httpService.axiosRef.get(url, {
        baseURL: this.base_url,
        params,
        timeout: this.timeout_ms,
      });
      return res.data;
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response
        ?.status;
      if (status === 404) {
        return [];
      }
      throw error;
    }
  }
}

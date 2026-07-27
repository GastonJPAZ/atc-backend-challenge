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
    return this.get('/zones');
  }

  getClubs(placeId: string): Promise<Club[]> {
    return this.get('/clubs', { placeId });
  }

  getClub(clubId: number): Promise<Club> {
    return this.get(`/clubs/${clubId}`);
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.get(`/clubs/${clubId}/courts`);
  }

  getCourt(clubId: number, courtId: number): Promise<Court> {
    return this.get(`/clubs/${clubId}/courts/${courtId}`);
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.get(`/clubs/${clubId}/courts/${courtId}/slots`, {
      date: moment(date).format('YYYY-MM-DD'),
    });
  }

  private get<T>(path: string, params?: Record<string, string>): Promise<T> {
    return this.httpService.axiosRef
      .get<T>(path, {
        baseURL: this.base_url,
        params,
        timeout: this.timeout_ms,
      })
      .then((res) => res.data);
  }
}

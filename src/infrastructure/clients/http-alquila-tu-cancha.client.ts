import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CLUBS_TTL, COURTS_TTL, RedisService, SLOTS_TTL } from '../cache';

@Injectable()
export class HTTPAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private base_url: string;

  constructor(
    private httpService: HttpService,
    config: ConfigService,
    private redis: RedisService,
  ) {
    this.base_url = config.get<string>('ATC_BASE_URL', 'http://localhost:4000');
  }

  async getClubs(placeId: string): Promise<Club[]> {
    const cacheKey = `clubs:${placeId}`;
    const cached = await this.redis.get<Club[]>(cacheKey);
    if (cached) return cached;

    const clubs = await this.httpService.axiosRef
      .get('clubs', {
        baseURL: this.base_url,
        params: { placeId },
      })
      .then((res) => res.data);

    await this.redis.set(cacheKey, clubs, CLUBS_TTL);
    return clubs;
  }

  async getCourts(clubId: number): Promise<Court[]> {
    const cacheKey = `courts:${clubId}`;
    const cached = await this.redis.get<Court[]>(cacheKey);
    if (cached) return cached;

    const courts = await this.httpService.axiosRef
      .get(`/clubs/${clubId}/courts`, { baseURL: this.base_url })
      .then((res) => res.data);

    await this.redis.set(cacheKey, courts, COURTS_TTL);
    return courts;
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const dateStr = moment(date).format('YYYY-MM-DD');
    const cacheKey = `slots:${clubId}:${courtId}:${dateStr}`;
    const cached = await this.redis.get<Slot[]>(cacheKey);
    if (cached) return cached;

    try {
      const slots = await this.httpService.axiosRef
        .get(`/clubs/${clubId}/courts/${courtId}/slots`, {
          baseURL: this.base_url,
          params: { date: dateStr },
        })
        .then((res) => res.data);

      await this.redis.set(cacheKey, slots, SLOTS_TTL);
      return slots;
    } catch (e: unknown) {
      if ((e as { response?: { status?: number } })?.response?.status === 404) {
        return [];
      }
      throw e;
    }
  }
}

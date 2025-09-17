import { Inject, Injectable } from '@nestjs/common';
import { CacheTtl } from 'src/domain/model/cache-ttl';
import { Club } from 'src/domain/model/club';
import { Court } from 'src/domain/model/court';
import { Slot } from 'src/domain/model/slot';
import { AlquilaTuCanchaClient } from 'src/domain/ports/aquila-tu-cancha.client';
import {
  I_CACHE_SERVICE,
  ICacheService,
} from 'src/domain/ports/cache.interface';

import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

@Injectable()
export class CachedAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private clubToPlaceMap = new Map<number, string>();

  constructor(
    private readonly client: HTTPAlquilaTuCanchaClient,
    @Inject(I_CACHE_SERVICE) private readonly cache: ICacheService,
  ) {}

  async getClubs(placeId: string): Promise<Club[]> {
    const key = `clubs:${placeId}`;
    const cached = await this.cache.get<Club[]>(key);
    if (cached) {
      return cached;
    }

    const result = await this.client.getClubs(placeId);
    result.forEach((club) => this.clubToPlaceMap.set(club.id, placeId));
    await this.cache.set(key, result, CacheTtl.CLUBS);
    return result;
  }

  async getCourts(clubId: number): Promise<Court[]> {
    const key = `courts:${clubId}`;
    const cached = await this.cache.get<Court[]>(key);
    if (cached) {
      return cached;
    }

    const result = await this.client.getCourts(clubId);
    await this.cache.set(key, result, CacheTtl.COURTS);
    return result;
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const dateStr = date.toISOString().split('T')[0];
    const key = `slots:${clubId}:${courtId}:${dateStr}`;
    const cached = await this.cache.get<Slot[]>(key);
    if (cached) {
      return cached;
    }

    const result = await this.client.getAvailableSlots(clubId, courtId, date);
    await this.cache.set(key, result, CacheTtl.SLOTS);
    return result;
  }

  getPlaceIdByClubId(clubId: number): string | null {
    return this.clubToPlaceMap.get(clubId) || null;
  }
}

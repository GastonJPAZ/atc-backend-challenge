import { Inject, Injectable } from '@nestjs/common';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { InMemoryCache } from '../cache/in-memory-cache';

export const HTTP_ALQUILA_TU_CANCHA_CLIENT = 'HTTP_ALQUILA_TU_CANCHA_CLIENT';

@Injectable()
export class CachedAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  constructor(
    @Inject(HTTP_ALQUILA_TU_CANCHA_CLIENT)
    private readonly httpClient: AlquilaTuCanchaClient,
    private readonly cache: InMemoryCache,
  ) {}

  async getClubs(placeId: string): Promise<Club[]> {
    const key = `clubs:${placeId}`;
    const cached = this.cache.get<Club[]>(key);
    if (cached) return cached;

    const clubs = await this.httpClient.getClubs(placeId);
    this.cache.set(key, clubs);

    // Reverse index: ClubUpdatedEvent only gives us a clubId, so we need
    // to remember which placeId searches included this club in order to
    // invalidate the right `clubs:*` entries later.
    for (const club of clubs) {
      const indexKey = `club-place-index:${club.id}`;
      const placeIds = this.cache.get<Set<string>>(indexKey) ?? new Set<string>();
      placeIds.add(placeId);
      this.cache.set(indexKey, placeIds);
    }

    return clubs;
  }

  async getCourts(clubId: number): Promise<Court[]> {
    const key = `courts:${clubId}`;
    const cached = this.cache.get<Court[]>(key);
    if (cached) return cached;

    const courts = await this.httpClient.getCourts(clubId);
    this.cache.set(key, courts);
    return courts;
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    const key = this.slotsKey(clubId, courtId, date);
    const cached = this.cache.get<Slot[]>(key);
    if (cached) return cached;

    const slots = await this.httpClient.getAvailableSlots(
      clubId,
      courtId,
      date,
    );
    this.cache.set(key, slots);
    return slots;
  }

  invalidateClub(clubId: number): void {
    const placeIds = this.cache.get<Set<string>>(`club-place-index:${clubId}`);
    if (!placeIds) return;
    for (const placeId of placeIds) {
      this.cache.delete(`clubs:${placeId}`);
    }
  }

  invalidateCourts(clubId: number): void {
    this.cache.delete(`courts:${clubId}`);
  }

  invalidateSlots(clubId: number, courtId: number, date: Date): void {
    this.cache.delete(this.slotsKey(clubId, courtId, date));
  }

  private slotsKey(clubId: number, courtId: number, date: Date): string {
    return `slots:${clubId}:${courtId}:${moment(date).format('YYYY-MM-DD')}`;
  }
}

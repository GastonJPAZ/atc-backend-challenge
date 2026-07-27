import { Injectable } from '@nestjs/common';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import {
  AvailabilityCache,
  CacheEntry,
} from '../../domain/ports/availability-cache.port';

@Injectable()
export class InMemoryAvailabilityCache implements AvailabilityCache {
  private clubsByPlace = new Map<string, CacheEntry<Club[]>>();
  private placeByClub = new Map<number, string>();
  private courtsByClub = new Map<number, CacheEntry<Court[]>>();
  private slotsByCourtAndDate = new Map<string, CacheEntry<Slot[]>>();
  private slotDatesByCourt = new Map<string, Set<string>>();

  async getClubs(placeId: string): Promise<CacheEntry<Club[]> | undefined> {
    return this.clubsByPlace.get(placeId);
  }

  async saveClubs(placeId: string, clubs: Club[]): Promise<void> {
    this.clubsByPlace.set(placeId, { value: clubs, storedAt: Date.now() });
    clubs.forEach((club) => this.placeByClub.set(club.id, placeId));
  }

  async getClub(clubId: number): Promise<CacheEntry<Club> | undefined> {
    const entry = this.entryContaining(clubId);
    if (!entry) {
      return undefined;
    }
    const club = entry.value.find((c) => c.id === clubId);
    return club && { value: club, storedAt: entry.storedAt };
  }

  async updateClub(club: Club): Promise<void> {
    const entry = this.entryContaining(club.id);
    if (!entry) {
      return;
    }
    entry.value = entry.value.map((c) => (c.id === club.id ? club : c));
  }

  async getCourts(clubId: number): Promise<CacheEntry<Court[]> | undefined> {
    return this.courtsByClub.get(clubId);
  }

  async saveCourts(clubId: number, courts: Court[]): Promise<void> {
    this.courtsByClub.set(clubId, { value: courts, storedAt: Date.now() });
  }

  async getSlots(
    clubId: number,
    courtId: number,
    date: string,
  ): Promise<CacheEntry<Slot[]> | undefined> {
    return this.slotsByCourtAndDate.get(this.slotsKey(clubId, courtId, date));
  }

  async saveSlots(
    clubId: number,
    courtId: number,
    date: string,
    slots: Slot[],
  ): Promise<void> {
    this.slotsByCourtAndDate.set(this.slotsKey(clubId, courtId, date), {
      value: slots,
      storedAt: Date.now(),
    });
    const courtKey = this.courtKey(clubId, courtId);
    const dates = this.slotDatesByCourt.get(courtKey) ?? new Set<string>();
    dates.add(date);
    this.slotDatesByCourt.set(courtKey, dates);
  }

  async getCachedSlotDates(clubId: number, courtId: number): Promise<string[]> {
    return [
      ...(this.slotDatesByCourt.get(this.courtKey(clubId, courtId)) ?? []),
    ];
  }

  private entryContaining(clubId: number): CacheEntry<Club[]> | undefined {
    const placeId = this.placeByClub.get(clubId);
    return placeId === undefined ? undefined : this.clubsByPlace.get(placeId);
  }

  private courtKey(clubId: number, courtId: number): string {
    return `${clubId}:${courtId}`;
  }

  private slotsKey(clubId: number, courtId: number, date: string): string {
    return `${clubId}:${courtId}:${date}`;
  }
}

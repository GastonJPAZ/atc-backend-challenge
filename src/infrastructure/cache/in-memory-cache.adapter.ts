import { Injectable } from '@nestjs/common';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { CachePort } from '../../domain/ports/cache.port';

function slotsKey(clubId: number, courtId: number, date: Date): string {
  const day = date.toISOString().slice(0, 10);
  return `${clubId}:${courtId}:${day}`;
}

@Injectable()
export class InMemoryCacheAdapter implements CachePort {
  private clubs = new Map<number, Club>();
  private clubIdsByPlace = new Map<string, number[]>();
  private courts = new Map<number, Court[]>();
  private availableSlots = new Map<string, Slot[]>();

  //Clubs

  async getClub(clubId: number): Promise<Club | undefined> {
    return this.clubs.get(clubId);
  }

  async setClub(club: Club): Promise<void> {
    this.clubs.set(club.id, club);
  }

  async invalidateClub(clubId: number): Promise<void> {
    this.clubs.delete(clubId);
  }

  async getClubIdsByPlace(placeId: string): Promise<number[] | undefined> {
    return this.clubIdsByPlace.get(placeId);
  }

  async setClubIdsByPlace(placeId: string, clubIds: number[]): Promise<void> {
    this.clubIdsByPlace.set(placeId, clubIds);
  }

  //Courts

  async getCourts(clubId: number): Promise<Court[] | undefined> {
    return this.courts.get(clubId);
  }

  async setCourts(clubId: number, courts: Court[]): Promise<void> {
    this.courts.set(clubId, courts);
  }

  async invalidateCourts(clubId: number): Promise<void> {
    this.courts.delete(clubId);
  }

  //Available slots

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[] | undefined> {
    return this.availableSlots.get(slotsKey(clubId, courtId, date));
  }

  async setAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    slots: Slot[],
  ): Promise<void> {
    this.availableSlots.set(slotsKey(clubId, courtId, date), slots);
  }

  async invalidateAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<void> {
    this.availableSlots.delete(slotsKey(clubId, courtId, date));
  }

  async invalidateAvailableSlotsForClub(clubId: number): Promise<void> {
    const prefix = `${clubId}:`;
    for (const key of this.availableSlots.keys()) {
      if (key.startsWith(prefix)) {
        this.availableSlots.delete(key);
      }
    }
  }
}
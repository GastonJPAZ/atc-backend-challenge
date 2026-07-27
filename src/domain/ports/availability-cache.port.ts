import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';

export const AVAILABILITY_CACHE = 'AVAILABILITY_CACHE';

export interface CacheEntry<T> {
  value: T;
  storedAt: number;
}

export interface AvailabilityCache {
  getClubs(placeId: string): Promise<CacheEntry<Club[]> | undefined>;
  saveClubs(placeId: string, clubs: Club[]): Promise<void>;
  getClub(clubId: number): Promise<CacheEntry<Club> | undefined>;
  updateClub(club: Club): Promise<void>;

  getCourts(clubId: number): Promise<CacheEntry<Court[]> | undefined>;
  saveCourts(clubId: number, courts: Court[]): Promise<void>;

  getSlots(
    clubId: number,
    courtId: number,
    date: string,
  ): Promise<CacheEntry<Slot[]> | undefined>;
  saveSlots(
    clubId: number,
    courtId: number,
    date: string,
    slots: Slot[],
  ): Promise<void>;
  getCachedSlotDates(clubId: number, courtId: number): Promise<string[]>;
}

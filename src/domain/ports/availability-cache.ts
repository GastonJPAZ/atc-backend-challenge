import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';

export const AVAILABILITY_CACHE = 'AVAILABILITY_CACHE';

export interface AvailabilityCache {
  getClubs(placeId: string): Promise<Club[] | null>;
  getStaleClubs(placeId: string): Promise<Club[] | null>;
  setClubs(placeId: string, clubs: Club[], ttl?: number): Promise<void>;
  getCourts(clubId: number): Promise<Court[] | null>;
  getStaleCourts(clubId: number): Promise<Court[] | null>;
  setCourts(clubId: number, courts: Court[], ttl?: number): Promise<void>;
  getSlots(clubId: number, courtId: number, date: Date): Promise<Slot[] | null>;
  getStaleSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[] | null>;
  setSlots(
    clubId: number,
    courtId: number,
    date: Date,
    slots: Slot[],
    ttl?: number,
  ): Promise<void>;
  invalidateSlots(clubId: number, courtId: number, date: Date): Promise<void>;
  invalidateCourts(clubId: number): Promise<void>;
  setClubPlace(clubId: number, placeId: string): Promise<void>;
  getClubPlace(clubId: number): Promise<string | null>;
  getClubCourtKeys(clubId: number): Promise<string[]>;
}

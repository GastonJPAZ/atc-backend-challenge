import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { Zone } from '../model/zone';
import { RequestPriority } from './request-priority';

export const ALQUILA_TU_CANCHA_CLIENT = 'ALQUILA_TU_CANCHA_CLIENT';
export interface AlquilaTuCanchaClient {
  getZones(priority?: RequestPriority): Promise<Zone[]>;
  getClubs(placeId: string, priority?: RequestPriority): Promise<Club[]>;
  getClub(clubId: number, priority?: RequestPriority): Promise<Club>;
  getCourts(clubId: number, priority?: RequestPriority): Promise<Court[]>;
  getCourt(
    clubId: number,
    courtId: number,
    priority?: RequestPriority,
  ): Promise<Court>;
  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    priority?: RequestPriority,
  ): Promise<Slot[]>;
}

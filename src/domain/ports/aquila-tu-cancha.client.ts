import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';

export const ALQUILA_TU_CANCHA_CLIENT = 'ALQUILA_TU_CANCHA_CLIENT';
export interface AlquilaTuCanchaClient {
  getClubs(placeId: string, signal?: AbortSignal): Promise<Club[]>;
  getCourts(clubId: number, signal?: AbortSignal): Promise<Court[]>;
  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    signal?: AbortSignal,
  ): Promise<Slot[]>;
}

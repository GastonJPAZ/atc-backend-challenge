import { Club, Zone } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';

export const ALQUILA_TU_CANCHA_CLIENT = 'ALQUILA_TU_CANCHA_CLIENT';
export interface AlquilaTuCanchaClient {
  // Lista las zonas (el warm-up las usa para descubrir los placeId a precargar).
  getZones(): Promise<Zone[]>;
  getClubs(placeId: string): Promise<Club[]>;
  getCourts(clubId: number): Promise<Court[]>;
  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]>;
}

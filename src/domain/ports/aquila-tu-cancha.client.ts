import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';
import { Zone } from '../model/zone';

export const ALQUILA_TU_CANCHA_CLIENT = 'ALQUILA_TU_CANCHA_CLIENT';

export interface ClientRequestOptions {
  priority?: 'high' | 'low';
}

export interface AlquilaTuCanchaClient {
  getZones(opts?: ClientRequestOptions): Promise<Zone[]>;
  getClubs(placeId: string, opts?: ClientRequestOptions): Promise<Club[]>;
  getCourts(clubId: number, opts?: ClientRequestOptions): Promise<Court[]>;
  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    opts?: ClientRequestOptions,
  ): Promise<Slot[]>;
}

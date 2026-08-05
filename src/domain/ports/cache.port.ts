import { Club } from '../model/club';
import { Court } from '../model/court';
import { Slot } from '../model/slot';

export const CACHE_PORT = 'CACHE_PORT';

export interface CachePort {
  //Clubs indexados por clubId, coincide 1 a 1 con los eventos
  getClub(clubId: number): Promise<Club | undefined>;
  setClub(club: Club): Promise<void>;
  invalidateClub(clubId: number): Promise<void>;

  getClubIdsByPlace(placeId: string): Promise<number[] | undefined>;
  setClubIdsByPlace(placeId: string, clubIds: number[]): Promise<void>;

  //Courts indexados por clubId, coincide 1 a 1 con los eventos
  getCourts(clubId: number): Promise<Court[] | undefined>;
  setCourts(clubId: number, courts: Court[]): Promise<void>;
  invalidateCourts(clubId: number): Promise<void>;

  //Available slots indexados por clubId + courtId + fecha
  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[] | undefined>;
  setAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    slots: Slot[],
  ): Promise<void>;
  invalidateAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<void>;

  /* 
    Invalida TODA la disponibilidad cacheada de un club (todas las canchas,
    todas las fechas). Se usa cuando cambia algo que puede afectar
    disponibilidad a nivel club entero (ej: openhours), sin que quien
    llama tenga que conocer/enumerar canchas ni fechas puntuales.
  */
  invalidateAvailableSlotsForClub(clubId: number): Promise<void>;
}
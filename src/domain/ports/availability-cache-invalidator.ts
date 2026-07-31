import { Slot } from '../model/slot';

export const AVAILABILITY_CACHE_INVALIDATOR = 'AVAILABILITY_CACHE_INVALIDATOR';

/**
 * Inbound port used by domain event handlers. Implementations keep cached
 * projections coherent without coupling the domain to a cache technology.
 */
export interface AvailabilityCacheInvalidator {
  invalidateClub(clubId: number, includingAvailability: boolean): void;
  invalidateCourt(clubId: number, courtId: number): void;
  removeBookedSlot(clubId: number, courtId: number, slot: Slot): void;
  restoreCancelledSlot(clubId: number, courtId: number, slot: Slot): void;
}

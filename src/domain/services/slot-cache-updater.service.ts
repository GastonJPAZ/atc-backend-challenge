import { Inject, Injectable } from '@nestjs/common';

import { Slot } from '../model/slot';
import {
  AVAILABILITY_CACHE,
  AvailabilityCache,
} from '../ports/availability-cache.port';

@Injectable()
export class SlotCacheUpdater {
  constructor(
    @Inject(AVAILABILITY_CACHE)
    private readonly cache: AvailabilityCache,
  ) {}

  async removeBookedSlot(
    clubId: number,
    courtId: number,
    slot: Slot,
  ): Promise<void> {
    await this.forEachCachedDate(clubId, courtId, async (date, slots) => {
      const remaining = slots.filter((s) => s.start !== slot.start);
      if (remaining.length !== slots.length) {
        await this.cache.saveSlots(clubId, courtId, date, remaining);
      }
    });
  }

  async restoreCancelledSlot(
    clubId: number,
    courtId: number,
    slot: Slot,
  ): Promise<void> {
    await this.forEachCachedDate(clubId, courtId, async (date, slots) => {
      if (slots.some((s) => s.start === slot.start)) {
        return;
      }
      const restored = this.withDate(slot, date);
      const updated = [...slots, restored].sort((a, b) =>
        a.start.localeCompare(b.start),
      );
      await this.cache.saveSlots(clubId, courtId, date, updated);
    });
  }

  private async forEachCachedDate(
    clubId: number,
    courtId: number,
    apply: (date: string, slots: Slot[]) => Promise<void>,
  ): Promise<void> {
    const dates = await this.cache.getCachedSlotDates(clubId, courtId);
    await Promise.all(
      dates.map(async (date) => {
        const cached = await this.cache.getSlots(clubId, courtId, date);
        if (cached) {
          await apply(date, cached.value);
        }
      }),
    );
  }

  private withDate(slot: Slot, date: string): Slot {
    return {
      price: slot.price,
      duration: slot.duration,
      datetime: `${date}${slot.datetime.slice(10)}`,
      start: slot.start,
      end: slot.end,
      _priority: slot._priority,
    };
  }
}

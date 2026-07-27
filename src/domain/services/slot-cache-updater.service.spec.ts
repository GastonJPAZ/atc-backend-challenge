import { InMemoryAvailabilityCache } from '../../infrastructure/cache/in-memory-availability-cache';
import { Slot } from '../model/slot';
import { SlotCacheUpdater } from './slot-cache-updater.service';

describe('SlotCacheUpdater', () => {
  let cache: InMemoryAvailabilityCache;
  let updater: SlotCacheUpdater;

  const slot = (start: string, date = '2022-08-20'): Slot => ({
    price: 4000,
    duration: 60,
    datetime: `${date} ${start}`,
    start,
    end: '23:59',
    _priority: 0,
  });

  beforeEach(async () => {
    cache = new InMemoryAvailabilityCache();
    updater = new SlotCacheUpdater(cache);
    await cache.saveSlots(1, 10, '2022-12-05', [slot('09:00', '2022-12-05')]);
    await cache.saveSlots(1, 10, '2022-12-06', [
      slot('09:00', '2022-12-06'),
      slot('11:00', '2022-12-06'),
    ]);
  });

  it('removes a booked slot from every cached date', async () => {
    await updater.removeBookedSlot(1, 10, slot('09:00'));

    const monday = await cache.getSlots(1, 10, '2022-12-05');
    const tuesday = await cache.getSlots(1, 10, '2022-12-06');
    expect(monday?.value).toEqual([]);
    expect(tuesday?.value).toEqual([slot('11:00', '2022-12-06')]);
  });

  it('restores a cancelled slot on every cached date, sorted and with the right datetime', async () => {
    await updater.restoreCancelledSlot(1, 10, slot('10:00'));

    const tuesday = await cache.getSlots(1, 10, '2022-12-06');
    expect(tuesday?.value.map((s) => s.start)).toEqual([
      '09:00',
      '10:00',
      '11:00',
    ]);
    expect(tuesday?.value[1].datetime).toEqual('2022-12-06 10:00');
  });

  it('strips unknown fields (like booked) from the restored slot', async () => {
    const eventSlot = { ...slot('10:00'), booked: false } as unknown as Slot;

    await updater.restoreCancelledSlot(1, 10, eventSlot);

    const tuesday = await cache.getSlots(1, 10, '2022-12-06');
    expect(tuesday?.value[1]).toEqual(slot('10:00', '2022-12-06'));
  });

  it('does not duplicate a slot that is already available', async () => {
    await updater.restoreCancelledSlot(1, 10, slot('09:00'));

    const monday = await cache.getSlots(1, 10, '2022-12-05');
    expect(monday?.value).toHaveLength(1);
  });

  it('is a no-op for courts with nothing cached', async () => {
    await expect(
      updater.removeBookedSlot(99, 99, slot('09:00')),
    ).resolves.toBeUndefined();
  });
});

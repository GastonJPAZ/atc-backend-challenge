import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CachedAlquilaTuCanchaClient } from './cached-alquila-tu-cancha.client';

describe('CachedAlquilaTuCanchaClient', () => {
  let upstream: jest.Mocked<AlquilaTuCanchaClient>;
  let client: CachedAlquilaTuCanchaClient;

  beforeEach(() => {
    upstream = {
      getClubs: jest.fn(),
      getCourts: jest.fn(),
      getAvailableSlots: jest.fn(),
    };
    client = new CachedAlquilaTuCanchaClient(
      upstream,
      new ConfigService({
        CACHE_TTL_SECONDS: 300,
        CACHE_FAILURE_RETRY_SECONDS: 5,
      }),
    );
  });

  it('caches successful reads', async () => {
    const clubs = [{ id: 1 } as Club];
    upstream.getClubs.mockResolvedValue(clubs);

    await expect(client.getClubs('place')).resolves.toBe(clubs);
    await expect(client.getClubs('place')).resolves.toBe(clubs);

    expect(upstream.getClubs).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent cache misses into one upstream request', async () => {
    let resolveRequest: (clubs: Club[]) => void = () => undefined;
    upstream.getClubs.mockImplementation(
      () =>
        new Promise<Club[]>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    const first = client.getClubs('place');
    const second = client.getClubs('place');
    await Promise.resolve();
    resolveRequest([{ id: 1 } as Club]);

    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(upstream.getClubs).toHaveBeenCalledTimes(1);
  });

  it('serves stale data when an invalidated entry cannot be refreshed', async () => {
    const clubs = [{ id: 1 } as Club];
    upstream.getClubs.mockResolvedValueOnce(clubs);
    await client.getClubs('place');
    client.invalidateClub(1, false);
    upstream.getClubs.mockRejectedValueOnce(new Error('upstream unavailable'));

    await expect(client.getClubs('place')).resolves.toBe(clubs);
    expect(upstream.getClubs).toHaveBeenCalledTimes(2);
  });

  it('applies booking and cancellation events directly to cached slots', async () => {
    const date = moment('2026-07-21').toDate();
    const slot: Slot = {
      price: 1000,
      duration: 60,
      datetime: '2026-07-21 10:00',
      start: '10:00',
      end: '11:00',
      _priority: 0,
    };
    upstream.getAvailableSlots.mockResolvedValue([slot]);
    await client.getAvailableSlots(1, 2, date);

    client.removeBookedSlot(1, 2, slot);
    await expect(client.getAvailableSlots(1, 2, date)).resolves.toEqual([]);

    client.restoreCancelledSlot(1, 2, slot);
    await expect(client.getAvailableSlots(1, 2, date)).resolves.toEqual([slot]);
    expect(upstream.getAvailableSlots).toHaveBeenCalledTimes(1);
  });

  it('invalidates availability only when club open hours changed', async () => {
    const date = moment('2026-07-21').toDate();
    const slot = {
      price: 1000,
      duration: 60,
      datetime: '2026-07-21 10:00',
      start: '10:00',
      end: '11:00',
      _priority: 0,
    };
    upstream.getAvailableSlots.mockResolvedValue([slot]);
    await client.getAvailableSlots(1, 2, date);

    client.invalidateClub(1, false);
    await client.getAvailableSlots(1, 2, date);
    expect(upstream.getAvailableSlots).toHaveBeenCalledTimes(1);

    client.invalidateClub(1, true);
    await client.getAvailableSlots(1, 2, date);
    expect(upstream.getAvailableSlots).toHaveBeenCalledTimes(2);
  });
});

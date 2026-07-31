import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import * as moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';
import { UpstreamRequestLimiter } from './upstream-request-limiter';

describe('HTTPAlquilaTuCanchaClient', () => {
  const get = jest.fn();
  let schedule: jest.Mock;
  let client: HTTPAlquilaTuCanchaClient;

  beforeEach(() => {
    get.mockReset();
    schedule = jest.fn((operation) => operation());
    client = new HTTPAlquilaTuCanchaClient(
      { axiosRef: { get } } as unknown as HttpService,
      new ConfigService({
        ATC_BASE_URL: 'http://provider:4000',
        ATC_TIMEOUT_MS: 4321,
      }),
      { schedule } as unknown as UpstreamRequestLimiter,
    );
  });

  it('uses the configured provider, timeout and query parameters', async () => {
    const clubs = [{ id: 1 } as Club];
    get.mockResolvedValue({ data: clubs });

    await expect(client.getClubs('place-id')).resolves.toBe(clubs);

    expect(get).toHaveBeenCalledWith('clubs', {
      baseURL: 'http://provider:4000',
      params: { placeId: 'place-id' },
      timeout: 4321,
    });
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it('maps upstream 404 responses for empty collections to empty arrays', async () => {
    get.mockRejectedValue({ response: { status: 404 } });

    await expect(client.getCourts(1)).resolves.toEqual([]);
    await expect(
      client.getAvailableSlots(1, 2, moment('2026-07-21').toDate()),
    ).resolves.toEqual([]);
  });

  it('calls the slots resource with an exact date and propagates other errors', async () => {
    const upstreamError = { response: { status: 503 } };
    get.mockRejectedValue(upstreamError);

    await expect(
      client.getAvailableSlots(1, 2, moment('2026-07-21').toDate()),
    ).rejects.toBe(upstreamError);
    expect(get).toHaveBeenCalledWith('/clubs/1/courts/2/slots', {
      baseURL: 'http://provider:4000',
      params: { date: '2026-07-21' },
      timeout: 4321,
    });
  });

  it('returns court data from the expected resource', async () => {
    const courts = [{ id: 2 } as Court];
    get.mockResolvedValue({ data: courts });

    await expect(client.getCourts(1)).resolves.toBe(courts);
    expect(get).toHaveBeenCalledWith('/clubs/1/courts', {
      baseURL: 'http://provider:4000',
      timeout: 4321,
    });
  });
});

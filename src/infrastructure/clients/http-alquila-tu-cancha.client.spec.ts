import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';

import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

describe('HTTPAlquilaTuCanchaClient', () => {
  const buildClient = (get: jest.Mock) => {
    const httpService = { axiosRef: { get } } as unknown as HttpService;
    const config = { get: () => 'http://mock' } as unknown as ConfigService;
    return new HTTPAlquilaTuCanchaClient(httpService, config);
  };

  it('returns an empty list when courts respond with 404', async () => {
    const client = buildClient(
      jest.fn().mockRejectedValue({ response: { status: 404 } }),
    );

    await expect(client.getCourts(1)).resolves.toEqual([]);
  });

  it('returns an empty list when slots respond with 404', async () => {
    const client = buildClient(
      jest.fn().mockRejectedValue({ response: { status: 404 } }),
    );

    await expect(
      client.getAvailableSlots(1, 2, new Date('2022-08-25')),
    ).resolves.toEqual([]);
  });

  it('rethrows non-404 errors', async () => {
    const client = buildClient(
      jest.fn().mockRejectedValue({ response: { status: 500 } }),
    );

    await expect(client.getCourts(1)).rejects.toEqual({
      response: { status: 500 },
    });
  });

  it('returns data on success', async () => {
    const client = buildClient(
      jest.fn().mockResolvedValue({ data: [{ start: '10:00' }] }),
    );

    await expect(
      client.getAvailableSlots(1, 2, new Date('2022-08-25')),
    ).resolves.toEqual([{ start: '10:00' }]);
  });
});

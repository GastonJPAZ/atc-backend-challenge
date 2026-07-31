import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

describe('HTTPAlquilaTuCanchaClient', () => {
  function makeClient(mockGet: jest.Mock) {
    const httpService = {
      axiosRef: { get: mockGet },
    };
    const config = {
      get: jest.fn().mockReturnValue('http://localhost:4000'),
    };
    return new HTTPAlquilaTuCanchaClient(httpService as any, config as any);
  }

  describe('getAvailableSlots', () => {
    it('returns [] on 404 (all slots booked)', async () => {
      const mockGet = jest.fn().mockRejectedValue({
        response: { status: 404 },
      });
      const client = makeClient(mockGet);

      const result = await client.getAvailableSlots(1, 2, new Date('2022-08-19'));

      expect(result).toEqual([]);
    });

    it('rethrows non-404 errors', async () => {
      const mockGet = jest.fn().mockRejectedValue(
        Object.assign(new Error('boom'), { response: { status: 500 } }),
      );
      const client = makeClient(mockGet);

      await expect(
        client.getAvailableSlots(1, 2, new Date('2022-08-19')),
      ).rejects.toThrow();
    });
  });

  describe('getCourts', () => {
    it('returns [] on 404 (club has no courts)', async () => {
      const mockGet = jest.fn().mockRejectedValue({
        response: { status: 404 },
      });
      const client = makeClient(mockGet);

      const result = await client.getCourts(1);

      expect(result).toEqual([]);
    });

    it('rethrows non-404 errors', async () => {
      const mockGet = jest.fn().mockRejectedValue(
        Object.assign(new Error('boom'), { response: { status: 500 } }),
      );
      const client = makeClient(mockGet);

      await expect(client.getCourts(1)).rejects.toThrow();
    });
  });
});

import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosInstance } from 'axios';
import moment from 'moment';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { RedisService } from '../cache';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';

describe('HTTPAlquilaTuCanchaClient', () => {
  let client: HTTPAlquilaTuCanchaClient;
  let httpService: jest.Mocked<HttpService>;
  let configService: jest.Mocked<ConfigService>;
  let redis: jest.Mocked<RedisService>;

  const clubsMock: Club[] = [
    { id: 1, name: 'Club 1' },
    { id: 2, name: 'Club 2' },
  ];
  const courtsMock: Court[] = [
    { id: 10, name: 'Court 1' },
    { id: 11, name: 'Court 2' },
  ];
  const slotsMock: Slot[] = [
    {
      price: 100,
      duration: 60,
      datetime: '2022-08-19 10:00',
      start: '10:00',
      end: '11:00',
      _priority: 0,
    },
  ];

  beforeEach(() => {
    redis = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delByPattern: jest.fn(),
    } as unknown as jest.Mocked<RedisService>;

    const axiosMock = {
      get: jest.fn(),
    } as unknown as jest.Mocked<AxiosInstance>;

    httpService = {
      axiosRef: axiosMock,
    } as unknown as jest.Mocked<HttpService>;

    configService = {
      get: jest.fn().mockReturnValue('http://localhost:4000'),
    } as unknown as jest.Mocked<ConfigService>;

    client = new HTTPAlquilaTuCanchaClient(httpService, configService, redis);
  });

  describe('getClubs', () => {
    it('returns cached clubs when cache hits', async () => {
      redis.get.mockResolvedValue(clubsMock);

      const result = await client.getClubs('place-1');

      expect(result).toEqual(clubsMock);
      expect(httpService.axiosRef.get).not.toHaveBeenCalled();
    });

    it('fetches from mock and caches on cache miss', async () => {
      redis.get.mockResolvedValue(null);
      (httpService.axiosRef.get as jest.Mock).mockResolvedValue({
        data: clubsMock,
      });

      const result = await client.getClubs('place-1');

      expect(result).toEqual(clubsMock);
      expect(httpService.axiosRef.get).toHaveBeenCalledWith('clubs', {
        baseURL: 'http://localhost:4000',
        params: { placeId: 'place-1' },
      });
      expect(redis.set).toHaveBeenCalledWith(
        'clubs:place-1',
        clubsMock,
        expect.any(Number),
      );
    });
  });

  describe('getCourts', () => {
    it('returns cached courts when cache hits', async () => {
      redis.get.mockResolvedValue(courtsMock);

      const result = await client.getCourts(1);

      expect(result).toEqual(courtsMock);
      expect(httpService.axiosRef.get).not.toHaveBeenCalled();
    });

    it('fetches from mock and caches on cache miss', async () => {
      redis.get.mockResolvedValue(null);
      (httpService.axiosRef.get as jest.Mock).mockResolvedValue({
        data: courtsMock,
      });

      const result = await client.getCourts(1);

      expect(result).toEqual(courtsMock);
      expect(httpService.axiosRef.get).toHaveBeenCalledWith('/clubs/1/courts', {
        baseURL: 'http://localhost:4000',
      });
      expect(redis.set).toHaveBeenCalledWith(
        'courts:1',
        courtsMock,
        expect.any(Number),
      );
    });
  });

  describe('getAvailableSlots', () => {
    const date = moment('2022-08-19').toDate();

    it('returns cached slots when cache hits', async () => {
      redis.get.mockResolvedValue(slotsMock);

      const result = await client.getAvailableSlots(1, 10, date);

      expect(result).toEqual(slotsMock);
      expect(httpService.axiosRef.get).not.toHaveBeenCalled();
    });

    it('fetches from mock and caches on cache miss', async () => {
      redis.get.mockResolvedValue(null);
      (httpService.axiosRef.get as jest.Mock).mockResolvedValue({
        data: slotsMock,
      });

      const result = await client.getAvailableSlots(1, 10, date);

      expect(result).toEqual(slotsMock);
      expect(httpService.axiosRef.get).toHaveBeenCalledWith(
        '/clubs/1/courts/10/slots',
        {
          baseURL: 'http://localhost:4000',
          params: { date: '2022-08-19' },
        },
      );
      expect(redis.set).toHaveBeenCalledWith(
        'slots:1:10:2022-08-19',
        slotsMock,
        expect.any(Number),
      );
    });

    it('returns empty array on 404 from mock', async () => {
      redis.get.mockResolvedValue(null);
      const axiosError = { response: { status: 404 } };
      (httpService.axiosRef.get as jest.Mock).mockRejectedValue(axiosError);

      const result = await client.getAvailableSlots(1, 10, date);

      expect(result).toEqual([]);
    });
  });
});

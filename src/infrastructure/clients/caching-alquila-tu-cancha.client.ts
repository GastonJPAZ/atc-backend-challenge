import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CachePort } from '../../domain/ports/cache.port';
import { clubsKey, courtsKey, slotsKey } from '../../domain/ports/cache-keys';
import { Priority, SlidingWindowRateLimiter } from '../rate-limit/rate-limiter';

export interface CachingClientOptions {
  freshTtlSeconds: number;
  staleTtlSeconds: number;
  requestTimeoutMs: number;
  acquireTimeoutMs: number;
  cacheTimeoutMs: number;
  retries: number;
}

type Fetcher<T> = (signal: AbortSignal) => Promise<T>;

interface Envelope<T> {
  value: T;
  storedAt: number;
}

export class CachingAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly inner: AlquilaTuCanchaClient,
    private readonly cache: CachePort,
    private readonly limiter: SlidingWindowRateLimiter,
    private readonly options: CachingClientOptions,
  ) {}

  getClubs(placeId: string): Promise<Club[]> {
    return this.readThrough(
      clubsKey(placeId),
      (signal) => this.inner.getClubs(placeId, signal),
      [],
    );
  }

  getCourts(clubId: number): Promise<Court[]> {
    return this.readThrough(
      courtsKey(clubId),
      (signal) => this.inner.getCourts(clubId, signal),
      [],
    );
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.readThrough(
      slotsKey(clubId, courtId, date),
      (signal) => this.inner.getAvailableSlots(clubId, courtId, date, signal),
      [],
    );
  }

  private async readThrough<T>(
    key: string,
    fetcher: Fetcher<T>,
    fallback: T,
  ): Promise<T> {
    const cached = await this.safeGet<Envelope<T>>(key);
    if (cached) {
      const ageMs = Date.now() - cached.storedAt;
      if (ageMs >= this.options.freshTtlSeconds * 1000) {
        this.revalidate(key, fetcher);
      }
      return cached.value;
    }
    try {
      return await this.fetchAndStore(
        key,
        fetcher,
        'high',
        this.options.retries,
      );
    } catch {
      return fallback;
    }
  }

  private revalidate<T>(key: string, fetcher: Fetcher<T>): void {
    void this.fetchAndStore(key, fetcher, 'low', 0).catch(() => undefined);
  }

  private fetchAndStore<T>(
    key: string,
    fetcher: Fetcher<T>,
    priority: Priority,
    retries: number,
  ): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }
    const request = (async () => {
      const value = await this.rateLimitedFetch(fetcher, priority, retries);
      await this.safeSet(key, { value, storedAt: Date.now() });
      return value;
    })().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, request);
    return request;
  }

  private async rateLimitedFetch<T>(
    fetcher: Fetcher<T>,
    priority: Priority,
    retries: number,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        await this.limiter.acquire(priority, this.options.acquireTimeoutMs);
      } catch (error) {
        lastError = error;
        break;
      }
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        this.options.requestTimeoutMs,
      );
      try {
        return await fetcher(controller.signal);
      } catch (error) {
        lastError = error;
        if (controller.signal.aborted) {
          break;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  private safeGet<T>(key: string): Promise<T | null> {
    return this.withDeadline(
      this.cache.get<T>(key),
      this.options.cacheTimeoutMs,
    ).catch(() => null);
  }

  private safeSet<T>(key: string, value: T): Promise<void> {
    return this.withDeadline(
      this.cache.set(key, value, this.options.staleTtlSeconds),
      this.options.cacheTimeoutMs,
    ).catch(() => undefined);
  }

  private withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('operation timed out')),
        ms,
      );
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }
}

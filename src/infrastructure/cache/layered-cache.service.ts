import { Injectable } from '@nestjs/common';

import { CachePort } from '../../domain/ports/cache.port';

@Injectable()
export class LayeredCache implements CachePort {
  constructor(
    private readonly l1: CachePort,
    private readonly l2: CachePort,
    private readonly l1TtlSeconds: number,
  ) {}

  async get<T>(key: string): Promise<T | null> {
    const local = await this.l1.get<T>(key).catch(() => null);
    if (local !== null) {
      return local;
    }
    const remote = await this.l2.get<T>(key).catch(() => null);
    if (remote !== null) {
      await this.l1.set(key, remote, this.l1TtlSeconds).catch(() => undefined);
    }
    return remote;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    await this.l1
      .set(key, value, this.effectiveL1Ttl(ttlSeconds))
      .catch(() => undefined);
    await this.l2.set(key, value, ttlSeconds).catch(() => undefined);
  }

  async del(key: string): Promise<void> {
    await this.l1.del(key).catch(() => undefined);
    await this.l2.del(key).catch(() => undefined);
  }

  async delByPrefix(prefix: string): Promise<void> {
    await this.l1.delByPrefix(prefix).catch(() => undefined);
    await this.l2.delByPrefix(prefix).catch(() => undefined);
  }

  private effectiveL1Ttl(ttlSeconds?: number): number {
    if (!ttlSeconds) {
      return this.l1TtlSeconds;
    }
    return Math.min(ttlSeconds, this.l1TtlSeconds);
  }
}

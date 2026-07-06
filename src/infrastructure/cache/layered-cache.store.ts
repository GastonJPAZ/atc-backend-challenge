import { Logger, OnModuleDestroy } from '@nestjs/common';

import { CacheEntry, CacheStore } from './cache-store';

// Cache en dos niveles: L1 memoria + L2 Redis. Si L2 se cae, sigue con L1.
export class LayeredCacheStore implements CacheStore, OnModuleDestroy {
  private readonly logger = new Logger(LayeredCacheStore.name);
  // Para loguear solo en las transiciones de disponibilidad del L2.
  private l2Available = true;

  constructor(
    private readonly l1: CacheStore, // memoria
    private readonly l2: CacheStore, // redis
  ) {}

  async get(key: string): Promise<CacheEntry | undefined> {
    const fromL1 = await this.l1.get(key);
    if (fromL1) {
      return fromL1;
    }
    const fromL2 = await this.safeL2(() => this.l2.get(key), 'get');
    if (fromL2) {
      // Copiar a L1 para acelerar las próximas lecturas.
      await this.l1.set(key, fromL2);
    }
    return fromL2;
  }

  async set(key: string, entry: CacheEntry): Promise<void> {
    await this.l1.set(key, entry);
    await this.safeL2(() => this.l2.set(key, entry), 'set');
  }

  async markStale(key: string): Promise<void> {
    await this.l1.markStale(key);
    await this.safeL2(() => this.l2.markStale(key), 'markStale');
  }

  async markStaleByPrefix(prefix: string): Promise<void> {
    await this.l1.markStaleByPrefix(prefix);
    await this.safeL2(
      () => this.l2.markStaleByPrefix(prefix),
      'markStaleByPrefix',
    );
  }

  async onModuleDestroy(): Promise<void> {
    // Cierra recursos del L2 (ej. la conexión a Redis) si los tiene.
    const l2 = this.l2 as Partial<OnModuleDestroy>;
    if (typeof l2.onModuleDestroy === 'function') {
      await l2.onModuleDestroy();
    }
  }

  // Ejecuta en el L2 tolerando su caída: si falla, sigue con L1.
  private async safeL2<T>(
    op: () => Promise<T>,
    label: string,
  ): Promise<T | undefined> {
    try {
      const result = await op();
      if (!this.l2Available) {
        this.l2Available = true;
        this.logger.log('L2 (Redis) disponible nuevamente.');
      }
      return result;
    } catch (error) {
      if (this.l2Available) {
        this.l2Available = false;
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `L2 (Redis) no disponible (${label}): ${message}. Se sigue con L1 (memoria).`,
        );
      }
      return undefined;
    }
  }
}

import { Injectable } from '@nestjs/common';

import { RequestDeduplicator } from '../../domain/ports/request-deduplicator';
import { MetricsService } from '../metrics/metrics.service';

@Injectable()
export class InMemoryRequestDeduplicator implements RequestDeduplicator {
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private totalDeduplicated = 0;

  constructor(private readonly metrics: MetricsService) {
    this.publishMetrics();
  }

  deduplicate<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) {
      this.totalDeduplicated++;
      this.metrics.log('dedup_saved', key);
      this.publishMetrics();
      return existing as Promise<T>;
    }

    const promise = Promise.resolve().then(fn);
    this.inFlight.set(key, promise);
    this.publishMetrics();
    void promise.then(
      () => this.remove(key, promise),
      () => this.remove(key, promise),
    );
    return promise;
  }

  private remove(key: string, promise: Promise<unknown>): void {
    if (this.inFlight.get(key) === promise) {
      this.inFlight.delete(key);
      this.publishMetrics();
    }
  }

  private publishMetrics(): void {
    this.metrics.updateDeduplicator(this.inFlight.size, this.totalDeduplicated);
  }
}

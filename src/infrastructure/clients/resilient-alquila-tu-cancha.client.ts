import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { Zone } from '../../domain/model/zone';
import {
  AlquilaTuCanchaClient,
  ClientRequestOptions,
} from '../../domain/ports/aquila-tu-cancha.client';
import { MetricsService } from '../metrics/metrics.service';
import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';
import { HTTPAlquilaTuCanchaClient } from './http-alquila-tu-cancha.client';
import { SlidingWindowRateLimiter } from './rate-limiter';

const QUEUE_SAMPLE_INTERVAL_MS = 1000;

@Injectable()
export class ResilientAlquilaTuCanchaClient
  implements AlquilaTuCanchaClient, OnModuleDestroy
{
  private readonly logger = new Logger(ResilientAlquilaTuCanchaClient.name);
  private readonly limiter: SlidingWindowRateLimiter;
  private readonly breaker: CircuitBreaker;
  private readonly queueSampler: NodeJS.Timeout;

  constructor(
    private readonly inner: HTTPAlquilaTuCanchaClient,
    config: ConfigService,
    private readonly metrics: MetricsService,
  ) {
    this.limiter = new SlidingWindowRateLimiter(
      parseInt(config.get('RATE_LIMIT_RPM', '50'), 10),
    );
    this.breaker = new CircuitBreaker(
      parseInt(config.get('CB_FAILURE_THRESHOLD', '5'), 10),
      parseInt(config.get('CB_RESET_TIMEOUT_MS', '30000'), 10),
    );
    this.metrics.setCircuitBreakerState(this.breaker.currentState);

    this.queueSampler = setInterval(
      () => this.sampleQueueGauges(),
      QUEUE_SAMPLE_INTERVAL_MS,
    );
    this.queueSampler.unref?.();
  }

  getZones(opts?: ClientRequestOptions): Promise<Zone[]> {
    return this.call(() => this.inner.getZones(), opts);
  }

  getClubs(placeId: string, opts?: ClientRequestOptions): Promise<Club[]> {
    return this.call(() => this.inner.getClubs(placeId), opts);
  }

  getCourts(clubId: number, opts?: ClientRequestOptions): Promise<Court[]> {
    return this.call(() => this.inner.getCourts(clubId), opts);
  }

  getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
    opts?: ClientRequestOptions,
  ): Promise<Slot[]> {
    return this.call(
      () => this.inner.getAvailableSlots(clubId, courtId, date),
      opts,
    );
  }

  onModuleDestroy(): void {
    clearInterval(this.queueSampler);
    this.limiter.destroy();
  }

  private async call<T>(
    fn: () => Promise<T>,
    opts?: ClientRequestOptions,
  ): Promise<T> {
    if (!this.breaker.tryAcquire()) {
      this.metrics.incCircuitBreakerOutcome('rejected');
      throw new CircuitOpenError();
    }

    const priority = opts?.priority ?? 'high';
    const waitStart = Date.now();
    await this.limiter.acquire(priority);
    this.metrics.observeRateLimiterWait(
      priority,
      (Date.now() - waitStart) / 1000,
    );

    const callStart = Date.now();
    try {
      const result = await fn();
      this.breaker.onSuccess();
      this.recordOutcome('success', callStart);
      return result;
    } catch (error) {
      this.breaker.onFailure();
      this.recordOutcome('failure', callStart);
      if (this.breaker.currentState === 'open') {
        this.logger.warn('Circuit breaker opened: mock API unavailable');
      }
      throw error;
    }
  }

  private recordOutcome(outcome: 'success' | 'failure', callStart: number): void {
    this.metrics.setCircuitBreakerState(this.breaker.currentState);
    this.metrics.incCircuitBreakerOutcome(outcome);
    this.metrics.observeUpstreamCall(outcome, (Date.now() - callStart) / 1000);
  }

  private sampleQueueGauges(): void {
    this.metrics.setRateLimiterQueueSize('high', this.limiter.pendingHigh);
    this.metrics.setRateLimiterQueueSize('low', this.limiter.pendingLow);
  }
}

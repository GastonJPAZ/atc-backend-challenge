import { Injectable } from '@nestjs/common';

import { CircuitOpenError } from '../../domain/errors/circuit-open.error';
import {
  CircuitBreaker,
  CircuitBreakerState,
  CircuitBreakerStats,
} from '../../domain/ports/circuit-breaker';
import { MetricsService } from '../metrics/metrics.service';

@Injectable()
export class InMemoryCircuitBreaker implements CircuitBreaker {
  private readonly failureThreshold = 5;
  private readonly openDurationMs = 30_000;
  private state: CircuitBreakerState = 'CLOSED';
  private failures = 0;
  private lastFailure: string | null = null;
  private openedAt: number | null = null;
  private halfOpenRequestInFlight = false;
  private totalRequests = 0;
  private successfulRequests = 0;

  constructor(private readonly metrics: MetricsService) {
    this.publishMetrics();
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    this.refreshState();
    if (this.state === 'OPEN') throw new CircuitOpenError();
    if (this.state === 'HALF_OPEN') {
      if (this.halfOpenRequestInFlight) throw new CircuitOpenError();
      this.halfOpenRequestInFlight = true;
    }

    const stateBeforeRequest = this.state;
    this.totalRequests++;
    try {
      const result = await fn();
      this.successfulRequests++;
      this.failures = 0;
      this.state = 'CLOSED';
      this.openedAt = null;
      this.halfOpenRequestInFlight = false;
      if (stateBeforeRequest === 'HALF_OPEN') {
        this.metrics.log('circuit_closed', 'La request de prueba fue exitosa');
      }
      this.publishMetrics();
      return result;
    } catch (error) {
      this.failures++;
      this.lastFailure = new Date(Date.now()).toISOString();
      this.halfOpenRequestInFlight = false;
      if (
        this.state === 'HALF_OPEN' ||
        this.failures >= this.failureThreshold
      ) {
        this.state = 'OPEN';
        this.openedAt = Date.now();
        this.metrics.log(
          'circuit_open',
          `${this.failures} fallos consecutivos`,
        );
      }
      this.publishMetrics();
      throw error;
    }
  }

  getState(): CircuitBreakerState {
    this.refreshState();
    return this.state;
  }

  getStats(): CircuitBreakerStats {
    this.refreshState();
    const stats = this.stats();
    this.metrics.updateCircuitBreaker(stats);
    return stats;
  }

  private refreshState(): void {
    if (
      this.state === 'OPEN' &&
      this.openedAt !== null &&
      Date.now() - this.openedAt >= this.openDurationMs
    ) {
      this.state = 'HALF_OPEN';
      this.halfOpenRequestInFlight = false;
      this.metrics.log(
        'circuit_half_open',
        'Habilitando una request de prueba',
      );
      this.publishMetrics();
    }
  }

  private publishMetrics(): void {
    this.metrics.updateCircuitBreaker(this.stats());
  }

  private stats(): CircuitBreakerStats {
    return {
      state: this.state,
      failures: this.failures,
      lastFailure: this.lastFailure,
      totalRequests: this.totalRequests,
      successfulRequests: this.successfulRequests,
    };
  }
}

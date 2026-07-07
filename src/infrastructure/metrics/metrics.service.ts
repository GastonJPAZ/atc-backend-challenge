import { Injectable } from '@nestjs/common';
import * as client from 'prom-client';

import { CacheLookupResult, MetricsPort } from '../../domain/ports/metrics.port';

export type MetricsPriority = 'high' | 'low';
export type CircuitBreakerState = 'closed' | 'half-open' | 'open';
export type CallOutcome = 'success' | 'failure' | 'rejected';

const CIRCUIT_STATE_VALUE: Record<CircuitBreakerState, number> = {
  closed: 0,
  'half-open': 1,
  open: 2,
};

@Injectable()
export class MetricsService implements MetricsPort {
  readonly registry = new client.Registry();

  private readonly rateLimiterQueueSize = new client.Gauge({
    name: 'rate_limiter_queue_size',
    help: 'Requests actualmente encolados en el rate limiter, por prioridad',
    labelNames: ['priority'],
    registers: [this.registry],
  });

  private readonly rateLimiterWaitSeconds = new client.Histogram({
    name: 'rate_limiter_wait_seconds',
    help: 'Tiempo esperado en el rate limiter antes de que arranque la llamada al mock',
    labelNames: ['priority'],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30],
    registers: [this.registry],
  });

  private readonly circuitBreakerState = new client.Gauge({
    name: 'circuit_breaker_state',
    help: 'Estado del circuit breaker (0=closed, 1=half-open, 2=open)',
    registers: [this.registry],
  });

  private readonly circuitBreakerOutcomes = new client.Counter({
    name: 'circuit_breaker_outcomes_total',
    help: 'Resultados de llamadas al mock a través del circuit breaker',
    labelNames: ['outcome'],
    registers: [this.registry],
  });

  private readonly upstreamCallDuration = new client.Histogram({
    name: 'upstream_call_duration_seconds',
    help: 'Duración de las llamadas al mock, ya pasado el rate limiter',
    labelNames: ['outcome'],
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10],
    registers: [this.registry],
  });

  private readonly cacheLookups = new client.Counter({
    name: 'cache_lookups_total',
    help: 'Lecturas del read model de AvailabilityService, por recurso y resultado (fresh/stale/miss)',
    labelNames: ['resource', 'result'],
    registers: [this.registry],
  });

  constructor() {
    client.collectDefaultMetrics({ register: this.registry });
  }

  setRateLimiterQueueSize(priority: MetricsPriority, size: number): void {
    this.rateLimiterQueueSize.set({ priority }, size);
  }

  observeRateLimiterWait(priority: MetricsPriority, seconds: number): void {
    this.rateLimiterWaitSeconds.observe({ priority }, seconds);
  }

  setCircuitBreakerState(state: CircuitBreakerState): void {
    this.circuitBreakerState.set(CIRCUIT_STATE_VALUE[state]);
  }

  incCircuitBreakerOutcome(outcome: CallOutcome): void {
    this.circuitBreakerOutcomes.inc({ outcome });
  }

  observeUpstreamCall(outcome: CallOutcome, seconds: number): void {
    this.upstreamCallDuration.observe({ outcome }, seconds);
  }

  recordCacheLookup(resource: string, result: CacheLookupResult): void {
    this.cacheLookups.inc({ resource, result });
  }
}

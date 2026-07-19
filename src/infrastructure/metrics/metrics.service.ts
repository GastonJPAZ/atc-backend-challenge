import { Injectable } from '@nestjs/common';

import { CircuitBreakerStats } from '../../domain/ports/circuit-breaker';

export type LogEntryType =
  | 'cache_hit'
  | 'cache_miss'
  | 'cache_stale'
  | 'rate_limit_consumed'
  | 'rate_limit_wait'
  | 'circuit_open'
  | 'circuit_closed'
  | 'circuit_half_open'
  | 'dedup_saved'
  | 'event_received';

export interface LogEntry {
  timestamp: Date;
  type: LogEntryType;
  detail: string;
}

@Injectable()
export class MetricsService {
  private cacheHits = 0;
  private cacheMisses = 0;
  private staleServed = 0;
  private tokensAvailable = 55;
  private requestsConsumed = 0;
  private circuitBreaker: CircuitBreakerStats = {
    state: 'CLOSED',
    failures: 0,
    lastFailure: null,
    totalRequests: 0,
    successfulRequests: 0,
  };
  private deduplicatorActiveKeys = 0;
  private totalDeduplicated = 0;
  private readonly activityLog: LogEntry[] = [];

  recordCacheHit(key = 'unknown'): void {
    this.cacheHits++;
    this.log('cache_hit', key);
  }
  recordCacheMiss(key = 'unknown'): void {
    this.cacheMisses++;
    this.log('cache_miss', key);
  }
  recordStaleServed(key = 'unknown'): void {
    this.staleServed++;
    this.log('cache_stale', key);
  }

  recordRateLimitConsumed(tokensAvailable: number): void {
    this.requestsConsumed++;
    this.tokensAvailable = tokensAvailable;
    this.log('rate_limit_consumed', `${tokensAvailable} tokens restantes`);
  }

  recordRateLimitWait(waitMs: number): void {
    this.log('rate_limit_wait', `Esperando ${waitMs} ms por cuota`);
  }

  updateRateLimitTokens(tokensAvailable: number): void {
    this.tokensAvailable = tokensAvailable;
  }

  updateCircuitBreaker(stats: CircuitBreakerStats): void {
    this.circuitBreaker = stats;
  }

  updateDeduplicator(activeKeys: number, totalDeduplicated: number): void {
    this.deduplicatorActiveKeys = activeKeys;
    this.totalDeduplicated = totalDeduplicated;
  }

  log(type: LogEntryType, detail: string): void {
    this.activityLog.push({ timestamp: new Date(), type, detail });
    if (this.activityLog.length > 50) this.activityLog.shift();
  }

  getLog(): LogEntry[] {
    return [...this.activityLog];
  }

  getMetrics() {
    const cacheTotal = this.cacheHits + this.cacheMisses;
    const circuitTotal = this.circuitBreaker.totalRequests;
    return {
      cache: {
        hits: this.cacheHits,
        misses: this.cacheMisses,
        hitRate: this.percentage(this.cacheHits, cacheTotal, 0),
        staleServed: this.staleServed,
      },
      rateLimit: {
        tokensAvailable: this.tokensAvailable,
        requestsConsumed: this.requestsConsumed,
      },
      circuitBreaker: {
        state: this.circuitBreaker.state,
        failures: this.circuitBreaker.failures,
        lastFailure: this.circuitBreaker.lastFailure,
        totalRequests: circuitTotal,
        successRate: this.percentage(
          this.circuitBreaker.successfulRequests,
          circuitTotal,
          100,
        ),
      },
      deduplicator: {
        activeKeys: this.deduplicatorActiveKeys,
        totalDeduplicated: this.totalDeduplicated,
      },
    };
  }

  private percentage(value: number, total: number, emptyValue: number): string {
    if (total === 0) return `${emptyValue}%`;
    return `${Math.round((value / total) * 100)}%`;
  }
}

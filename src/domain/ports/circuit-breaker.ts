export const CIRCUIT_BREAKER = 'CIRCUIT_BREAKER';

export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerStats {
  state: CircuitBreakerState;
  failures: number;
  lastFailure: string | null;
  totalRequests: number;
  successfulRequests: number;
}

export interface CircuitBreaker {
  execute<T>(fn: () => Promise<T>): Promise<T>;
  getState(): CircuitBreakerState;
  getStats(): CircuitBreakerStats;
}

export const RATE_LIMITER = 'RATE_LIMITER';

export interface RateLimiter {
  acquire(): Promise<void>;
}

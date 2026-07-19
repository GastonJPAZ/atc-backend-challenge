import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { RateLimiter } from '../../domain/ports/rate-limiter';
import { MetricsService } from '../metrics/metrics.service';

export const TOKEN_BUCKET_SCRIPT = `
local bucket_key = KEYS[1]
local window_key = KEYS[2]
local capacity = tonumber(ARGV[1])
local refill_per_ms = tonumber(ARGV[2])
local window_ms = tonumber(ARGV[3])
local redis_time = redis.call('TIME')
local now = redis_time[1] * 1000 + math.floor(redis_time[2] / 1000)
redis.call('ZREMRANGEBYSCORE', window_key, '-inf', now - window_ms)
local window_count = redis.call('ZCARD', window_key)
local bucket = redis.call('HMGET', bucket_key, 'tokens', 'updated_at')
local tokens = tonumber(bucket[1]) or capacity
local updated_at = tonumber(bucket[2]) or now
tokens = math.min(capacity, tokens + math.max(0, now - updated_at) * refill_per_ms)
local allowed = 0
local wait_ms = 0
if tokens >= 1 and window_count < capacity then
  tokens = tokens - 1
  allowed = 1
  window_count = window_count + 1
  local sequence = redis.call('HINCRBY', bucket_key, 'sequence', 1)
  redis.call('ZADD', window_key, now, tostring(now) .. ':' .. tostring(sequence))
elseif tokens < 1 then
  wait_ms = math.ceil((1 - tokens) / refill_per_ms)
end
if window_count >= capacity and allowed == 0 then
  local oldest = redis.call('ZRANGE', window_key, 0, 0, 'WITHSCORES')
  if oldest[2] then
    wait_ms = math.max(wait_ms, math.ceil(oldest[2] + window_ms - now))
  end
end
redis.call('HMSET', bucket_key, 'tokens', tokens, 'updated_at', now)
redis.call('PEXPIRE', bucket_key, window_ms * 2)
redis.call('PEXPIRE', window_key, window_ms * 2)
local effective_tokens = math.max(0, math.min(tokens, capacity - window_count))
return { allowed, math.max(1, wait_ms), effective_tokens }
`;

@Injectable()
export class RedisRateLimiter implements RateLimiter, OnModuleDestroy {
  private readonly logger = new Logger(RedisRateLimiter.name);
  private readonly redis: Redis;
  private readonly capacity = 55;
  private readonly windowMs = 60_000;
  private readonly refillPerMs = this.capacity / this.windowMs;

  constructor(config: ConfigService, private readonly metrics: MetricsService) {
    const redisUrl = config.get<string>('REDIS_URL', 'redis://localhost:6379');
    this.logger.log(`Initializing Redis rate limiter at ${redisUrl}`);
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
    this.redis.on('ready', () =>
      this.logger.log('Redis rate limiter connection ready'),
    );
    this.redis.on('error', (error) =>
      this.logger.error(`Redis rate limiter error: ${error.message}`),
    );
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  async acquire(): Promise<void> {
    while (true) {
      const result = (await this.redis.eval(
        TOKEN_BUCKET_SCRIPT,
        2,
        'rate-limit:{atc-mock}:bucket',
        'rate-limit:{atc-mock}:window',
        this.capacity,
        this.refillPerMs,
        this.windowMs,
      )) as [number, number, number];
      const tokensAvailable = Math.max(0, Math.floor(Number(result[2])));
      if (Number(result[0]) === 1) {
        this.metrics.recordRateLimitConsumed(tokensAvailable);
        return;
      }
      this.metrics.updateRateLimitTokens(tokensAvailable);
      this.metrics.recordRateLimitWait(Math.max(1, Number(result[1])));
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(1, Number(result[1]))),
      );
    }
  }
}

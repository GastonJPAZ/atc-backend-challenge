import { HttpModule } from '@nestjs/axios';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { Redis } from 'ioredis';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { SlotAvailabilityChangedHandler } from './domain/handlers/slot-availability-changed.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { CACHE, CachePort } from './domain/ports/cache.port';
import { InMemoryCache } from './infrastructure/cache/in-memory-cache.service';
import { LayeredCache } from './infrastructure/cache/layered-cache.service';
import { RedisCache } from './infrastructure/cache/redis-cache.service';
import { CachingAlquilaTuCanchaClient } from './infrastructure/clients/caching-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
import { SlidingWindowRateLimiter } from './infrastructure/rate-limit/rate-limiter';

function envNumber(
  config: ConfigService,
  key: string,
  fallback: number,
): number {
  const value = Number(config.get(key, fallback));
  return Number.isFinite(value) ? value : fallback;
}

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    HTTPAlquilaTuCanchaClient,
    {
      provide: CACHE,
      useFactory: (config: ConfigService) => {
        const logger = new Logger('Redis');
        const redis = new Redis(
          config.get<string>('REDIS_URL', 'redis://localhost:6379'),
          { maxRetriesPerRequest: 2 },
        );
        redis.on('error', (err) => logger.warn(`Redis error: ${err.message}`));
        return new LayeredCache(
          new InMemoryCache(),
          new RedisCache(redis),
          envNumber(config, 'CACHE_L1_TTL_SECONDS', 10),
        );
      },
      inject: [ConfigService],
    },
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useFactory: (
        inner: HTTPAlquilaTuCanchaClient,
        cache: CachePort,
        config: ConfigService,
      ) => {
        const limit = envNumber(config, 'ATC_MAX_REQUESTS_PER_MINUTE', 50);
        const limiter = new SlidingWindowRateLimiter(limit, 60_000);
        return new CachingAlquilaTuCanchaClient(inner, cache, limiter, {
          freshTtlSeconds: envNumber(config, 'CACHE_FRESH_TTL_SECONDS', 60),
          staleTtlSeconds: envNumber(
            config,
            'CACHE_STALE_TTL_SECONDS',
            7 * 24 * 60 * 60,
          ),
          requestTimeoutMs: envNumber(config, 'ATC_REQUEST_TIMEOUT_MS', 10_000),
          acquireTimeoutMs: envNumber(config, 'ATC_ACQUIRE_TIMEOUT_MS', 10_000),
          cacheTimeoutMs: envNumber(config, 'CACHE_TIMEOUT_MS', 1_000),
          retries: envNumber(config, 'ATC_MAX_RETRIES', 1),
        });
      },
      inject: [HTTPAlquilaTuCanchaClient, CACHE, ConfigService],
    },
    GetAvailabilityHandler,
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotAvailabilityChangedHandler,
  ],
})
export class AppModule {}

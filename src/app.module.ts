import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { SlotBookedHandler } from './domain/handlers/slot-booked.handler';
import { SlotCancelledHandler } from './domain/handlers/slot-cancelled.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { CACHE_PORT, CachePort } from './domain/ports/cache.port';
import { METRICS_PORT } from './domain/ports/metrics.port';
import { AvailabilityService } from './domain/services/availability.service';
import { InMemoryCacheClient } from './infrastructure/cache/in-memory-cache.client';
import { RedisCacheClient } from './infrastructure/cache/redis-cache.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { ResilientAlquilaTuCanchaClient } from './infrastructure/clients/resilient-alquila-tu-cancha.client';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
import { MetricsController } from './infrastructure/metrics/metrics.controller';
import { MetricsService } from './infrastructure/metrics/metrics.service';
import { WarmupService } from './infrastructure/workers/warmup.service';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController, MetricsController],
  providers: [
    HTTPAlquilaTuCanchaClient,
    MetricsService,
    { provide: METRICS_PORT, useExisting: MetricsService },
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useFactory: (
        inner: HTTPAlquilaTuCanchaClient,
        config: ConfigService,
        metrics: MetricsService,
      ) => new ResilientAlquilaTuCanchaClient(inner, config, metrics),
      inject: [HTTPAlquilaTuCanchaClient, ConfigService, MetricsService],
    },
    {
      provide: CACHE_PORT,
      useFactory: (config: ConfigService): CachePort => {
        const redisUrl = config.get<string>('REDIS_URL');
        return redisUrl
          ? new RedisCacheClient(redisUrl)
          : new InMemoryCacheClient();
      },
      inject: [ConfigService],
    },
    AvailabilityService,
    GetAvailabilityHandler,
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotBookedHandler,
    SlotCancelledHandler,
    WarmupService,
  ],
})
export class AppModule {}

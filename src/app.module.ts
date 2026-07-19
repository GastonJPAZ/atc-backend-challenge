import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { SlotAvailableHandler } from './domain/handlers/slot-available.handler';
import { SlotBookedHandler } from './domain/handlers/slot-booked.handler';
import { AVAILABILITY_CACHE } from './domain/ports/availability-cache';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { CIRCUIT_BREAKER } from './domain/ports/circuit-breaker';
import { RATE_LIMITER } from './domain/ports/rate-limiter';
import { REQUEST_DEDUPLICATOR } from './domain/ports/request-deduplicator';
import { RedisAvailabilityCache } from './infrastructure/cache/redis-availability.cache';
import { InMemoryCircuitBreaker } from './infrastructure/circuit-breaker/in-memory-circuit-breaker';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { DashboardController } from './infrastructure/controllers/dashboard.controller';
import { EventsController } from './infrastructure/controllers/events.controller';
import { MetricsController } from './infrastructure/controllers/metrics.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
import { InMemoryRequestDeduplicator } from './infrastructure/deduplicator/in-memory-request-deduplicator';
import { EventsMetricsInterceptor } from './infrastructure/metrics/events-metrics.interceptor';
import { MetricsService } from './infrastructure/metrics/metrics.service';
import { RedisRateLimiter } from './infrastructure/rate-limiter/redis-rate-limiter';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [
    SearchController,
    EventsController,
    MetricsController,
    DashboardController,
  ],
  providers: [
    MetricsService,
    EventsMetricsInterceptor,
    { provide: AVAILABILITY_CACHE, useClass: RedisAvailabilityCache },
    { provide: RATE_LIMITER, useClass: RedisRateLimiter },
    { provide: CIRCUIT_BREAKER, useClass: InMemoryCircuitBreaker },
    {
      provide: REQUEST_DEDUPLICATOR,
      useClass: InMemoryRequestDeduplicator,
    },
    { provide: ALQUILA_TU_CANCHA_CLIENT, useClass: HTTPAlquilaTuCanchaClient },
    GetAvailabilityHandler,
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotBookedHandler,
    SlotAvailableHandler,
  ],
})
export class AppModule {}

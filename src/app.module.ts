import { HttpModule } from '@nestjs/axios';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import Redis from 'ioredis';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { SlotBookedHandler } from './domain/handlers/slot-booked.handler';
import { SlotCancelledHandler } from './domain/handlers/slot-cancelled.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { AVAILABILITY_CACHE } from './domain/ports/availability-cache.port';
import { SlotCacheUpdater } from './domain/services/slot-cache-updater.service';
import { SlotsRefresher } from './domain/services/slots-refresher.service';
import { InMemoryAvailabilityCache } from './infrastructure/cache/in-memory-availability-cache';
import { RedisAvailabilityCache } from './infrastructure/cache/redis-availability-cache';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { RateLimitedAlquilaTuCanchaClient } from './infrastructure/clients/rate-limited-alquila-tu-cancha.client';
import { RequestScheduler } from './infrastructure/clients/request-scheduler';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
import { CacheWarmupService } from './infrastructure/warmup/cache-warmup.service';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    HTTPAlquilaTuCanchaClient,
    RequestScheduler,
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useClass: RateLimitedAlquilaTuCanchaClient,
    },
    {
      provide: AVAILABILITY_CACHE,
      useFactory: (config: ConfigService) => {
        const redisUrl = config.get<string>('REDIS_URL');
        if (!redisUrl) {
          new Logger('AppModule').log(
            'REDIS_URL not set, using in-memory cache',
          );
          return new InMemoryAvailabilityCache();
        }
        return new RedisAvailabilityCache(
          new Redis(redisUrl, { maxRetriesPerRequest: 2 }),
        );
      },
      inject: [ConfigService],
    },
    SlotsRefresher,
    SlotCacheUpdater,
    CacheWarmupService,
    GetAvailabilityHandler,
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotBookedHandler,
    SlotCancelledHandler,
  ],
})
export class AppModule {}

import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { SlotBookedHandler } from './domain/handlers/slot-booked.handler';
import { SlotCancelledHandler } from './domain/handlers/slot-cancelled.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { AVAILABILITY_CACHE } from './domain/ports/availability-cache';
import { FRESHNESS_REPORTER } from './domain/ports/freshness-reporter';
import { CACHE_REPOSITORY } from './infrastructure/cache/cache.repository';
import { RedisAvailabilityCache } from './infrastructure/cache/redis-availability-cache';
import { RedisCacheRepository } from './infrastructure/cache/redis-cache.repository';
import { CachedAlquilaTuCanchaClient } from './infrastructure/clients/cached-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { RequestContext } from './infrastructure/context/request-context';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
import { CacheWarmerService } from './infrastructure/warmup/cache-warmer.service';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    RequestContext,
    {
      // El mismo objeto que lleva la prioridad de la operación es el que
      // registra si la respuesta salió degradada.
      provide: FRESHNESS_REPORTER,
      useExisting: RequestContext,
    },
    {
      provide: CACHE_REPOSITORY,
      useClass: RedisCacheRepository,
    },
    HTTPAlquilaTuCanchaClient,
    {
      // El dominio pide el puerto y recibe el cliente cacheado, que decora al
      // HTTP. Cambiar la estrategia de cache no toca una línea del dominio.
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useClass: CachedAlquilaTuCanchaClient,
    },
    {
      provide: AVAILABILITY_CACHE,
      useClass: RedisAvailabilityCache,
    },
    CacheWarmerService,
    GetAvailabilityHandler,
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotBookedHandler,
    SlotCancelledHandler,
  ],
})
export class AppModule {}

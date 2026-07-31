import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { SlotBookedHandler } from './domain/handlers/slot-booked.handler';
import { SlotAvailableHandler } from './domain/handlers/slot-cancelled.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { CACHE_STORE } from './domain/ports/cache.store';
import { CACHE_INVALIDATOR } from './domain/ports/cache-invalidator';
import { IndexedCacheInvalidator } from './infrastructure/cache/cache-invalidator';
import { RedisCacheStore } from './infrastructure/cache/redis-cache.store';
import {
  ATC_UPSTREAM_CLIENT,
  CachingAlquilaTuCanchaClient,
} from './infrastructure/clients/caching-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import {
  ATC_HTTP_CLIENT,
  ResilientAlquilaTuCanchaClient,
} from './infrastructure/clients/resilient-alquila-tu-cancha.client';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    // Agregado por Iván Bazán: cadena de decorators sobre el puerto del client.
    //
    //   ALQUILA_TU_CANCHA_CLIENT ──> Caching ──> ATC_UPSTREAM_CLIENT ──> Resilient
    //                                   │                                    └──> ATC_HTTP_CLIENT
    //                                   └── CACHE_STORE ──> RedisCacheStore
    //
    // El handler sigue pidiendo ALQUILA_TU_CANCHA_CLIENT y no se entera de que hay un caché y una
    // capa de resiliencia en el medio: no cambió ni una línea. Intercalar la resiliencia entera
    // costó un archivo nuevo y estas tres líneas, sin tocar ninguna de las dos puntas.
    {
      provide: ATC_HTTP_CLIENT,
      useClass: HTTPAlquilaTuCanchaClient,
    },
    {
      provide: ATC_UPSTREAM_CLIENT,
      useClass: ResilientAlquilaTuCanchaClient,
    },
    {
      provide: CACHE_STORE,
      useClass: RedisCacheStore,
    },
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useClass: CachingAlquilaTuCanchaClient,
    },
    {
      provide: CACHE_INVALIDATOR,
      useClass: IndexedCacheInvalidator,
    },
    GetAvailabilityHandler,
    // Agregado por Iván Bazán: el controller ya publicaba los cuatro eventos, pero sólo
    // `ClubUpdatedHandler` escuchaba y únicamente para loguear.
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotBookedHandler,
    SlotAvailableHandler,
  ],
})
export class AppModule {}

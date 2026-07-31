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
    // Agregado por Iván Bazán: cadena de decorator de la Fase 3.
    //
    //   ALQUILA_TU_CANCHA_CLIENT ──> CachingAlquilaTuCanchaClient
    //                                      │
    //                                      ├── ATC_UPSTREAM_CLIENT ──> HTTPAlquilaTuCanchaClient
    //                                      └── CACHE_STORE ─────────> RedisCacheStore
    //
    // El handler sigue pidiendo ALQUILA_TU_CANCHA_CLIENT y no se entera de que ahora hay un caché
    // en el medio: `get-availability.handler.ts` no cambió ni una línea en esta fase. Eso es lo
    // que compra el patrón decorator sobre meter el caché adentro del handler.
    // Agregado por Iván Bazán: resiliencia (Fase 4). Se intercala entre el caché y el HTTP, así
    // que sólo raciona el tráfico que el caché no pudo resolver:
    //
    //   caché ──> ATC_UPSTREAM_CLIENT ──> resiliencia ──> ATC_HTTP_CLIENT ──> HTTP
    //
    // Ninguna de las dos puntas se enteró del cambio: el decorator de caché sigue pidiendo
    // ATC_UPSTREAM_CLIENT y el client HTTP sigue siendo el mismo. Es la ventaja de haber dejado la
    // cadena armada con tokens en la Fase 3.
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
    // Agregado por Iván Bazán: invalidación por eventos (Fase 5). Comparte el mismo CACHE_STORE
    // que el decorator — es la condición para que lo que uno escribe el otro lo pueda borrar.
    {
      provide: CACHE_INVALIDATOR,
      useClass: IndexedCacheInvalidator,
    },
    GetAvailabilityHandler,
    // Agregado por Iván Bazán: los cuatro handlers de eventos. El controller ya los publicaba
    // desde el inicio; hasta ahora sólo `ClubUpdatedHandler` escuchaba, y sólo para loguear.
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotBookedHandler,
    SlotAvailableHandler,
  ],
})
export class AppModule {}

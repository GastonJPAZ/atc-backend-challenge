import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { SlotsChangedHandler } from './domain/handlers/slots-changed.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { AVAILABILITY_CACHE } from './domain/ports/availability-cache';
import { CACHE_STORE } from './infrastructure/cache/cache-store';
import { createCacheStore } from './infrastructure/cache/cache-store.factory';
import { CachedAlquilaTuCanchaClient } from './infrastructure/clients/cached-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
import { WarmupService } from './infrastructure/services/warmup.service';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    // Cliente HTTP hacia el mock (lo envuelve el cache).
    HTTPAlquilaTuCanchaClient,
    // Backend del cache: memoria o Redis según CACHE_STORE.
    {
      provide: CACHE_STORE,
      useFactory: createCacheStore,
      inject: [ConfigService],
    },
    // Única instancia del cache, compartida por lectura e invalidación (useExisting).
    CachedAlquilaTuCanchaClient,
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useExisting: CachedAlquilaTuCanchaClient,
    },
    {
      provide: AVAILABILITY_CACHE,
      useExisting: CachedAlquilaTuCanchaClient,
    },
    GetAvailabilityHandler,
    // Handlers de eventos: mantienen el cache fresco.
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotsChangedHandler,
    // Precarga y mantiene caliente el cache.
    WarmupService,
  ],
})
export class AppModule {}

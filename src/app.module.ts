import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import {
  SlotAvailableHandler,
  SlotBookedHandler,
} from './domain/handlers/slot-availability-changed.handlers';
import {
  ALQUILA_TU_CANCHA_CLIENT,
  UPSTREAM_ALQUILA_TU_CANCHA_CLIENT,
} from './domain/ports/aquila-tu-cancha.client';
import { AVAILABILITY_CACHE_INVALIDATOR } from './domain/ports/availability-cache-invalidator';
import { CachedAlquilaTuCanchaClient } from './infrastructure/clients/cached-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { UpstreamRequestLimiter } from './infrastructure/clients/upstream-request-limiter';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    {
      provide: UPSTREAM_ALQUILA_TU_CANCHA_CLIENT,
      useClass: HTTPAlquilaTuCanchaClient,
    },
    CachedAlquilaTuCanchaClient,
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useExisting: CachedAlquilaTuCanchaClient,
    },
    {
      provide: AVAILABILITY_CACHE_INVALIDATOR,
      useExisting: CachedAlquilaTuCanchaClient,
    },
    UpstreamRequestLimiter,
    GetAvailabilityHandler,
    ClubUpdatedHandler,
    CourtUpdatedHandler,
    SlotBookedHandler,
    SlotAvailableHandler,
  ],
})
export class AppModule {}

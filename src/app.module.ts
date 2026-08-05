import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { InMemoryCacheAdapter } from './infrastructure/cache/in-memory-cache.adapter';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
// news memory cache adapter
import { CACHE_PORT } from './domain/ports/cache.port';
// news handlers
import { SlotBookedHandler } from './domain/handlers/slot-booked.handler';
import { SlotAvailableHandler } from './domain/handlers/slot-available.handler';
import { CourtUpdatedHandler } from './domain/handlers/court-updated.handler';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useClass: HTTPAlquilaTuCanchaClient,
    },
    {
      provide: CACHE_PORT,
      useClass: InMemoryCacheAdapter,
    },
    GetAvailabilityHandler,
    ClubUpdatedHandler,
    SlotBookedHandler,
    SlotAvailableHandler,
    CourtUpdatedHandler,
  ],
})
export class AppModule {}

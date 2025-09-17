import { HttpModule } from '@nestjs/axios';
import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { I_CACHE_SERVICE, ICacheService } from './domain/ports/cache.interface';
import { CachedAlquilaTuCanchaClient } from './infrastructure/clients/cached-alquila-tu-cancha.client';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';
import { NestJsCacheService } from './infrastructure/services/nestjs-cache.service';

@Module({
  imports: [
    HttpModule,
    CqrsModule,
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    CacheModule.register({
      isGlobal: true,
    }),
  ],
  controllers: [SearchController, EventsController],
  providers: [
    HTTPAlquilaTuCanchaClient,
    CachedAlquilaTuCanchaClient,
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useFactory: (client: HTTPAlquilaTuCanchaClient, cache: ICacheService) =>
        new CachedAlquilaTuCanchaClient(client, cache),
      inject: [HTTPAlquilaTuCanchaClient, I_CACHE_SERVICE],
    },
    { provide: I_CACHE_SERVICE, useClass: NestJsCacheService },
    GetAvailabilityHandler,
    ClubUpdatedHandler,
  ],
})
export class AppModule {}

import { HttpModule } from '@nestjs/axios';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { Redis } from 'ioredis';

import { ClubUpdatedHandler } from './domain/handlers/club-updated.handler';
import { GetAvailabilityHandler } from './domain/handlers/get-availability.handler';
import { ALQUILA_TU_CANCHA_CLIENT } from './domain/ports/aquila-tu-cancha.client';
import { CACHE } from './domain/ports/cache.port';
import { RedisCache } from './infrastructure/cache/redis-cache.service';
import { HTTPAlquilaTuCanchaClient } from './infrastructure/clients/http-alquila-tu-cancha.client';
import { EventsController } from './infrastructure/controllers/events.controller';
import { SearchController } from './infrastructure/controllers/search.controller';

@Module({
  imports: [HttpModule, CqrsModule, ConfigModule.forRoot()],
  controllers: [SearchController, EventsController],
  providers: [
    {
      provide: ALQUILA_TU_CANCHA_CLIENT,
      useClass: HTTPAlquilaTuCanchaClient,
    },
    {
      provide: CACHE,
      useFactory: (config: ConfigService) => {
        const logger = new Logger('Redis');
        const client = new Redis(
          config.get<string>('REDIS_URL', 'redis://localhost:6379'),
          { maxRetriesPerRequest: 2 },
        );
        client.on('error', (err) => logger.warn(`Redis error: ${err.message}`));
        return new RedisCache(client);
      },
      inject: [ConfigService],
    },
    GetAvailabilityHandler,
    ClubUpdatedHandler,
  ],
})
export class AppModule {}

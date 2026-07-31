import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

import { CacheStore } from '../../domain/ports/cache.store';

const CONNECT_TIMEOUT_MS = 5000;

@Injectable()
export class RedisCacheStore
  implements CacheStore, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(RedisCacheStore.name);
  private readonly redis: Redis;

  constructor(config: ConfigService) {
    this.redis = new Redis(
      config.get<string>('REDIS_URL', 'redis://localhost:6379'),
      {
        // Agregado por Iván Bazán: con Redis caído los comandos tienen que FALLAR RÁPIDO en vez de
        // encolarse. Con la cola offline (el default) cada búsqueda esperaría en lugar de ir al
        // upstream, y el caché se volvería el cuello de botella. Fallar rápido degrada a "sin
        // caché" en vez de a "sin servicio", porque el decorator trata el error como un miss.
        //
        // No se usa `commandTimeout`: ioredis 5.3.2 crea un setTimeout por comando y no lo libera,
        // así que filtraba un timer por consulta (detectado con `jest --detectOpenHandles`).
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
      },
    );

    this.redis.on('error', (error: Error) =>
      this.logger.warn(`Redis no disponible: ${error.message}`),
    );
  }

  // Agregado por Iván Bazán: espera acotada a que la conexión esté lista. Hace falta por
  // `enableOfflineQueue: false` — sin ella, todo comando previo a la conexión se rechaza, y las
  // primeras búsquedas irían al upstream sin llegar a guardar sus resultados. Nunca falla el
  // arranque: sin Redis la app sirve sin caché mientras ioredis reintenta por su cuenta.
  async onModuleInit(): Promise<void> {
    if (this.redis.status === 'ready') {
      return;
    }

    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.redis.removeListener('ready', finish);
        resolve();
      };

      const timer = setTimeout(() => {
        this.logger.warn(
          `Redis no estuvo listo en ${CONNECT_TIMEOUT_MS}ms; se arranca sin caché y se ` +
            'seguirá reintentando en segundo plano.',
        );
        finish();
      }, CONNECT_TIMEOUT_MS);

      this.redis.once('ready', finish);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }

  async del(keys: string[]): Promise<void> {
    if (keys.length === 0) {
      return;
    }
    await this.redis.del(...keys);
  }

  async addToSet(
    key: string,
    member: string,
    ttlSeconds: number,
  ): Promise<void> {
    // Agregado por Iván Bazán: SADD + EXPIRE en un MULTI, porque un fallo entre dos round-trips
    // sueltos dejaría el índice sin vencimiento. El EXPIRE se reaplica en cada agregado: el índice
    // tiene que sobrevivir a la última fecha que indexa, no a la primera.
    await this.redis.multi().sadd(key, member).expire(key, ttlSeconds).exec();
  }

  async membersOf(key: string): Promise<string[]> {
    return this.redis.smembers(key);
  }
}

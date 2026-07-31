import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

import { CacheStore } from '../../domain/ports/cache.store';

// Agregado por Iván Bazán: cuánto se espera a que Redis esté listo durante el arranque. Es un
// techo, no una espera fija: si conecta antes, sigue de largo.
const CONNECT_TIMEOUT_MS = 5000;

// Agregado por Iván Bazán: adaptador de Redis para el puerto CacheStore.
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
        // Agregado por Iván Bazán: si Redis no está disponible, los comandos tienen que FALLAR
        // RÁPIDO en vez de encolarse. Con la cola offline activada (el default) un Redis caído
        // dejaría cada búsqueda esperando en vez de ir al upstream: el caché, que existe para
        // acelerar, se convertiría en el cuello de botella. El decorator trata el error como un
        // miss, así que fallar rápido degrada a "sin caché" en lugar de a "sin servicio".
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        // Agregado por Iván Bazán: acá había un `commandTimeout: 1000`. Se quitó a propósito:
        // ioredis 5.3.2 crea un `setTimeout` por comando para implementarlo y no lo libera al
        // completarse, así que cada consulta de caché filtraba un timer. Se detectó con
        // `jest --detectOpenHandles`, que reportó los handles apuntando a `Command.setTimeout`.
        // El fallo rápido ante un Redis caído ya lo dan `enableOfflineQueue: false` y
        // `maxRetriesPerRequest: 1`; lo único que se resigna es el caso de un Redis que acepta
        // conexiones pero responde lento, que a cambio de una fuga de recursos no vale la pena.
      },
    );

    // Agregado por Iván Bazán: obligatorio. `Redis` es un EventEmitter y un evento 'error' sin
    // listener tumba el proceso entero de Node. Un caché no disponible nunca debe matar la API.
    this.redis.on('error', (error: Error) =>
      this.logger.warn(`Redis no disponible: ${error.message}`),
    );
  }

  // Agregado por Iván Bazán: espera acotada a que la conexión esté lista antes de servir tráfico.
  //
  // Hace falta por `enableOfflineQueue: false`: ioredis conecta de forma asincrónica y, sin cola
  // offline, todo comando emitido antes de estar conectado se rechaza al instante. El decorator
  // trata ese rechazo como un miss, así que sin esta espera las primeras búsquedas tras el arranque
  // irían al upstream y —peor— sus resultados tampoco se guardarían: el caché arrancaría vacío y
  // tardaría en poblarse, gastando presupuesto del rate limit justo en el momento más frágil.
  //
  // Nunca falla el arranque. Si Redis no está, se loguea y la app sirve sin caché mientras ioredis
  // sigue reintentando por su cuenta: un caché ausente degrada el rendimiento, no el servicio.
  async onModuleInit(): Promise<void> {
    if (this.redis.status === 'ready') {
      return;
    }

    await new Promise<void>((resolve) => {
      const finish = () => {
        // clearTimeout obligatorio: un timer sin limpiar queda como handle abierto y evita que el
        // proceso termine. Ya nos pasó una vez en esta fase con el `commandTimeout` de ioredis.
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

  // Agregado por Iván Bazán: cierra la conexión al bajar el módulo. Sin esto el socket queda
  // abierto: en producción filtra conexiones entre reinicios, y en los tests Jest no termina
  // porque le queda un handle vivo.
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
    // `DEL` sin argumentos es un error de sintaxis en Redis, y una lista vacía es un caso normal
    // (un evento que no tiene nada que invalidar).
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
    // Agregado por Iván Bazán: SADD + EXPIRE en un MULTI. Si fueran dos round-trips sueltos, un
    // fallo entre medio dejaría el índice sin vencimiento — y una clave sin TTL es exactamente lo
    // que el contrato prohíbe. El EXPIRE se reaplica en cada agregado: el índice tiene que
    // sobrevivir a la última fecha que indexa, no a la primera.
    await this.redis.multi().sadd(key, member).expire(key, ttlSeconds).exec();
  }

  async membersOf(key: string): Promise<string[]> {
    return this.redis.smembers(key);
  }
}

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { Club } from '../../domain/model/club';
import { Court } from '../../domain/model/court';
import { Slot } from '../../domain/model/slot';
import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { CACHE_STORE, CacheStore } from '../../domain/ports/cache.store';
import { toDateKey } from '../../shared/date/date-key';
import { CLOCK, Clock, systemClock } from '../../shared/resilience/clock';
import { cacheKeys, cacheTtlSeconds } from '../cache/cache-keys';

// Agregado por Iván Bazán (Fase 4): sobre en el que se guarda todo valor cacheado.
//   v = el valor;  f = hasta cuándo se considera FRESCO (epoch en ms).
// Nombres de una letra a propósito: se serializan en cada clave y multiplicarlos por miles de
// entradas hace que la diferencia se note en memoria de Redis.
interface EntradaCacheada<T> {
  v: T;
  f: number;
}

// Agregado por Iván Bazán: token del client envuelto. El decorator depende del PUERTO y no de
// `HTTPAlquilaTuCanchaClient`: si dependiera de la clase concreta, la dirección de la dependencia
// sería decorator → implementación en vez de decorator → contrato, y envolver otra implementación
// (o testearlo con un doble) obligaría a tocar el decorator. Con un token aparte, `app.module`
// arma la cadena caché → HTTP sin que ninguna de las dos puntas se entere.
export const ATC_UPSTREAM_CLIENT = 'ATC_UPSTREAM_CLIENT';

// Agregado por Iván Bazán: caché read-through como DECORATOR del puerto (Fase 3).
//
// Por qué decorator y no caché adentro del handler: el handler es dominio y no tiene por qué saber
// que existe un caché. Implementando la misma interfaz, `GetAvailabilityHandler` queda idéntico —
// ni siquiera se recompila— y la arquitectura hexagonal se mantiene. Como efecto secundario, la
// paralelización de la Fase 2 y el caché se componen solos: el handler dispara 24 llamadas al
// puerto y el decorator resuelve desde Redis las que puede.
@Injectable()
export class CachingAlquilaTuCanchaClient implements AlquilaTuCanchaClient {
  private readonly logger = new Logger(CachingAlquilaTuCanchaClient.name);

  // Agregado por Iván Bazán: single-flight. Mapa de fetches en curso indexados por clave de caché.
  // Sin esto, N búsquedas concurrentes en frío del mismo placeId disparan N llamadas idénticas al
  // upstream (estampida de caché): el caché recién sirve DESPUÉS de que la primera termine, y
  // hasta entonces todas ven miss. Con 24 requests por búsqueda y 60/min de presupuesto, dos
  // búsquedas simultáneas en frío alcanzan para empezar a comer 429 — y por el Bug B del mock cada
  // 429 quema presupuesto de forma permanente.
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(ATC_UPSTREAM_CLIENT)
    private readonly upstream: AlquilaTuCanchaClient,
    @Inject(CACHE_STORE)
    private readonly cache: CacheStore,
    // CLOCK no se registra en `app.module`: `@Optional()` resuelve `undefined` y cae en el reloj
    // del sistema. Los tests construyen la clase a mano con un reloj falso para poder vencer la
    // frescura sin esperar tiempo real.
    @Optional()
    @Inject(CLOCK)
    private readonly clock: Clock = systemClock,
  ) {}

  async getClubs(placeId: string): Promise<Club[]> {
    return this.readThrough(
      cacheKeys.clubs(placeId),
      cacheTtlSeconds.clubs,
      () => this.upstream.getClubs(placeId),
      // Índice inverso: los eventos traen `clubId`, pero los clubes se cachean por `placeId`.
      // Sin esto, un `club_updated` no tiene forma de saber qué clave `clubs:*` invalidar.
      (clubs) =>
        Promise.all(
          clubs.map((club) =>
            this.cache.set(
              cacheKeys.clubPlace(club.id),
              placeId,
              cacheTtlSeconds.index,
            ),
          ),
        ).then(() => undefined),
    );
  }

  async getCourts(clubId: number): Promise<Court[]> {
    return this.readThrough(
      cacheKeys.courts(clubId),
      cacheTtlSeconds.courts,
      () => this.upstream.getCourts(clubId),
      // Índice de canchas: `club_updated` con `openhours` tiene que invalidar los slots de todas
      // las canchas del club. Si `courts:{clubId}` ya venció, este índice es la única forma de
      // enumerarlas — por eso vive más que los datos que indexa.
      (courts) =>
        this.cache.set(
          cacheKeys.courtIds(clubId),
          courts.map((court) => court.id),
          cacheTtlSeconds.index,
        ),
    );
  }

  async getAvailableSlots(
    clubId: number,
    courtId: number,
    date: Date,
  ): Promise<Slot[]> {
    return this.readThrough(
      cacheKeys.slots(clubId, courtId, date),
      cacheTtlSeconds.slots,
      () => this.upstream.getAvailableSlots(clubId, courtId, date),
      // Índice de fechas: registra qué fechas de esta cancha están REALMENTE en caché. La Fase 5
      // lo lee para invalidar exactamente esas y no una ventana adivinada de 8 días.
      () =>
        this.cache.addToSet(
          cacheKeys.slotDates(clubId, courtId),
          toDateKey(date),
          cacheTtlSeconds.index,
        ),
    );
  }

  // Agregado por Iván Bazán: read-through genérico. Hit ⇒ se devuelve lo cacheado sin tocar el
  // upstream. Miss ⇒ se busca upstream (deduplicado por single-flight), se guarda y se actualiza
  // el índice correspondiente.
  private async readThrough<T>(
    key: string,
    freshnessSeconds: number,
    fetchUpstream: () => Promise<T>,
    updateIndex: (value: T) => Promise<void>,
  ): Promise<T> {
    const entrada = await this.readCache<EntradaCacheada<T>>(key);

    // Agregado por Iván Bazán: la comparación es contra `null`, no un chequeo de veracidad.
    // Un `[]` cacheado es un HIT legítimo: "está guardado que este club no tiene canchas" es
    // información valiosa, y con `if (!cached)` se re-preguntaría al upstream por todo lo que no
    // existe — justo el caso que más conviene cachear, porque el 404 igual cuesta una request.
    if (entrada !== null && entrada.f > this.clock.now()) {
      return entrada.v;
    }

    return this.singleFlight(key, async () => {
      try {
        const fresh = await fetchUpstream();
        await this.writeCache(key, fresh, freshnessSeconds, updateIndex);
        return fresh;
      } catch (error) {
        // Agregado por Iván Bazán (Fase 4): FALLBACK A STALE. Implementa literalmente la regla del
        // enunciado "es preferible devolver resultados desactualizados que no devolver nada".
        //
        // Se llega acá con un valor vencido en mano y el upstream sin responder. Devolverlo es
        // estrictamente mejor que un 500: el usuario ve disponibilidad de hace un rato en vez de un
        // error. El valor sigue en Redis porque la retención (24h) es mucho mayor que la frescura.
        //
        // Sólo se propaga el error cuando NO hay absolutamente nada guardado — ahí no hay
        // alternativa que inventar.
        if (entrada !== null) {
          this.logger.warn(
            `${key}: el upstream falló (${messageOf(
              error,
            )}); se sirve el valor cacheado vencido`,
          );
          return entrada.v;
        }
        throw error;
      }
    });
  }

  private singleFlight<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }
    // El `finally` limpia el mapa pase lo que pase: si un fetch falla y la entrada quedara, la
    // clave quedaría envenenada con una promesa rechazada y toda búsqueda futura fallaría.
    const running = task().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, running);
    return running;
  }

  // Agregado por Iván Bazán: un fallo del caché degrada a "sin caché", nunca a "sin servicio".
  // Redis caído se trata como miss y la búsqueda sigue contra el upstream. La Fase 4 agrega el
  // camino inverso (upstream caído ⇒ servir stale desde caché).
  private async readCache<T>(key: string): Promise<T | null> {
    try {
      return await this.cache.get<T>(key);
    } catch (error) {
      this.logger.warn(`No se pudo leer ${key} del caché: ${messageOf(error)}`);
      return null;
    }
  }

  private async writeCache<T>(
    key: string,
    value: T,
    freshnessSeconds: number,
    updateIndex: (value: T) => Promise<void>,
  ): Promise<void> {
    try {
      // Agregado por Iván Bazán: la frescura viaja DENTRO del valor y la clave se guarda con la
      // retención larga. Así el TTL de Redis deja de significar "hasta cuándo sirve" y pasa a
      // significar "hasta cuándo se conserva por las dudas", que son dos cosas distintas y es
      // justo lo que habilita el fallback a stale sin tocar el contrato de CacheStore.
      const entrada: EntradaCacheada<T> = {
        v: value,
        f: this.clock.now() + freshnessSeconds * 1000,
      };
      await this.cache.set(key, entrada, cacheTtlSeconds.retention);
      await updateIndex(value);
    } catch (error) {
      // No se relanza: no poder guardar en caché no es motivo para fallar una búsqueda que ya
      // tiene la respuesta del upstream en la mano.
      this.logger.warn(
        `No se pudo guardar ${key} en el caché: ${messageOf(error)}`,
      );
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

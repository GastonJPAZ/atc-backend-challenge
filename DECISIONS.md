# DECISIONS — Registro detallado del challenge

> Registro **detallado** por fase: qué se hizo, por qué, alternativas evaluadas y links.
> Mi registro detallado del challenge: qué hice, por qué, alternativas que evalué y links consultados. Referencia técnica personal (el resumen ejecutivo que entrego está en `PR.md`).

## Contexto

Optimizar `GET /search` (disponibilidad de canchas) para que responda **lo más rápido posible**, con **datos actualizados**, que **soporte alto tráfico** y **degrade con elegancia** si la mock (fuente de verdad) está caída — sin romper el contrato de respuesta ni la arquitectura hexagonal + CQRS (Command Query Responsibility Segregation).

## Estado base (antes de optimizar)

Medido sobre `GetAvailabilityHandler` y el mock (`mock/server.js`, `mock/data/`):

- **Fan-out secuencial N+1:** 1 `getClubs` + N `getCourts` + N·M `getAvailableSlots`, todo `await` en serie.
- Ejemplo real (`placeId=ChIJW9fXNZNTtpURV6VYAumGQOw`, Rosario: 7 clubs, ~16 canchas):
  - **~24 requests a la mock en serie.**
  - Latencia ≈ 3s (clubs) + 7×1s (courts) + 16×0,5s (slots) ≈ **~18s por búsqueda**.
  - Una sola búsqueda usa 24 de las 60 req/min; **~3 búsquedas casi simultáneas (72 req) superan el límite → HTTP 429**.
- **Rate limit de la mock:** global, **60 req/min**, decaimiento deslizante (cada request se descuenta 60s después, individual; no hay reset por ventana). **Compartido entre todos los endpoints** (`mock/server.js:16-29`).
- **Latencias mock:** `/clubs` 3s · `/clubs/:id` 300ms · `/courts` 1s · `/slots` 500ms.
- **Fragilidad ante 404 (fuente de verdad):** `/courts` y `/slots` responden **404 cuando están vacíos** (`mock/server.js:88,138`). El cliente HTTP actual hace `res.data` sin manejar el error → **una búsqueda falla por completo si algún club no tiene canchas o alguna cancha no tiene slots disponibles**. → A corregir en la capa de cliente resiliente (mapear 404 → vacío).
- **Mock caída → la búsqueda rompe** (error propagado, sin fallback).
- **3 eventos publicados sin handler** (huérfanos): `SlotBookedEvent`, `SlotAvailableEvent`, `CourtUpdatedEvent`. `ClubUpdatedHandler` sólo loguea. → Enganche natural para la invalidación de cache.
- Modelos `Club` y `Court` incompletos (`// TODO: fill`).

## Decisiones de arquitectura

### Cache: Redis detrás de un `CachePort`
Redis vía `docker-compose` (permitido por las reglas). Elegido por: sobrevive reinicios (no arranca en frío contra el rate limit) y escala horizontal (compartible entre instancias → "alto tráfico"). Detrás de un puerto de dominio para mantener hexagonal y testear con un fake in-memory (sin Redis real en tests).
- **Alternativa descartada — cache in-memory (`CacheModule`):** más simple pero se pierde al reiniciar y no escala horizontalmente; débil para "alto tráfico". El puerto deja la puerta abierta a cambiarlo (de hecho dejé `InMemoryCache` como adapter alternativo).
- **Alternativa mencionada — Dragonfly:** datastore *wire-compatible* con el protocolo Redis (multi-threaded, más throughput por nodo). No reemplaza al cliente `ioredis`, sino al *servidor*: sería cambiar sólo la imagen en `docker-compose`, misma `REDIS_URL`, **cero cambios de código** (todo está detrás del `CachePort`). Se deja Redis por ser el estándar universal; Dragonfly queda como drop-in si se necesita más rendimiento.
- **Cliente:** `ioredis`. Fijado en **5.3.2** (no la última 5.11.x) porque las últimas versiones publican sus `.d.ts` con sintaxis de TS 4.5+ (`import { type ... }`) y el proyecto está pineado en **TS 4.3.5** → error de parseo (no lo salva `skipLibCheck`). Se prioriza no tocar el stack pineado antes que subir TypeScript.
- *Nota honesta:* la degradación ante "mock caída" NO es el motivo de Redis (la cubre cualquier cache mientras el proceso viva); Redis sólo aporta ahí en el caso "reinicio con mock caída".

### Granularidad del cache
Por llamada upstream — `clubs:{placeId}`, `courts:{clubId}`, `slots:{clubId}:{courtId}:{date}` — para invalidar quirúrgicamente ante eventos.

### Frescura: stale-while-revalidate (SWR) + fallback-to-stale
`/search` siempre se sirve desde cache (fresco o stale); nunca bloquea esperando a la mock. Ante error/429/timeout → servir stale; sólo si no hay nada cacheado, vacío. Nunca 500. (Regla: preferir datos viejos a no devolver nada.)
- Refs: RFC 5861 (`stale-while-revalidate` / `stale-if-error`) — https://www.rfc-editor.org/rfc/rfc5861 · https://web.dev/articles/stale-while-revalidate

### Estrategia ante eventos: híbrido C (caliente) + B (frío)
- **C — Invalidar + revalidar en background** para claves recién consultadas: se marca stale conservando el valor viejo; la revalidación corre en background, gobernada por el rate limiter (prioridad `low`).
- **B — Lazy** para claves nunca consultadas: refetch en el próximo read; no se gasta budget en lo que nadie mira.
- **Alternativa descartada — A (refetch inmediato/eager):** quema el rate limit en datos que quizás nadie consulta y choca con "funcionar con cualquier `EVENT_INTERVAL_SECONDS`" (intervalo corto → budget agotado, búsquedas reales starved).
- Detalles: (1) **priorización de budget** — misses de búsquedas en vivo > revalidaciones de background; (2) **single-flight / coalescing** por clave — múltiples eventos sobre la misma clave en una ventana → una sola revalidación.

### Rate limiting saliente: ventana deslizante <60/min
Alrededor del cliente HTTP, con headroom, para que warm-ups y revalidaciones nunca disparen 429. Se implementó como **ventana deslizante** (mismo modelo que la mock; ver "Fase 3 — Hardening"). Fan-out de una búsqueda en frío paralelizado con `Promise.all`, acotado por el limiter.
- Refs: sliding window — https://blog.cloudflare.com/counting-things-a-lot-of-different-things/ · token bucket (alternativa evaluada) — https://en.wikipedia.org/wiki/Token_bucket · rate limiters (Stripe) — https://stripe.com/blog/rate-limiters

### Mapeo evento → invalidación
| Evento | Afecta | Acción |
|---|---|---|
| `booking_created` / `booking_cancelled` | `slots:{club}:{court}:{fecha}` | invalidar + (revalidar si caliente) |
| `club_updated` con `openhours` | disponibilidad del club + info estática | invalidar ambas |
| `club_updated` sin `openhours` | sólo info estática | invalidar estática |
| `court_updated` (`name`,`attributes`) | sólo info estática de la cancha | invalidar estática |

## Registro por fase

### Fase 0 — Limpieza de nombres
Renombrados (sólo `src/`, no rompe reglas; el compilador valida los imports):
- `get-availaiblity.query.ts` → `get-availability.query.ts` (typo).
- `slot-cancelled.event.ts` → `slot-available.event.ts` (el archivo contradecía a la clase `SlotAvailableEvent`).
Sin cambios de comportamiento. `yarn build` + `yarn test` verdes.

### Fase 1 — Baseline + golden-master
- Documentado el estado base medible (arriba).
- Ampliado `get-availability.handler.spec.ts` con un **test de caracterización (golden-master)** que fija el output actual del handler (composición clubs→courts→slots, orden preservado, passthrough de campos estáticos, caso sin clubs → `[]`). Sirve como oráculo de equivalencia: tras el refactor (paralelización + cache), el mismo input debe producir el mismo output.
- Refs: characterization tests (Feathers) — https://en.wikipedia.org/wiki/Characterization_test · golden master / approval — https://approvaltests.com/ · Practical Test Pyramid — https://martinfowler.com/articles/practical-test-pyramid.html

### Fase 2 — Modelos + capa de cache (Redis)
- **Modelos completados** (`Club`, `Court`, con sub-tipos `OpenHour`, `Sport`) según las formas reales de `mock/data/*.json` (verificadas en ambos placeIds). `Club` no incluye `courts` ni `Court` incluye `available`: esos campos los agrega `ClubWithAvailability` (y la mock los omite en los endpoints correspondientes).
- **`CachePort`** (`src/domain/ports/cache.port.ts`): `get`/`set` (con TTL opcional) / `del` / `delByPrefix` (este último para invalidación por prefijo — p. ej. todos los `slots:{club}:*` ante cambio de `openhours`).
- **Adapters** (`src/infrastructure/cache/`): `RedisCache` (ioredis; `delByPrefix` vía `SCAN`+`DEL` para no bloquear como `KEYS`) e `InMemoryCache` (Map + expiración por timestamp, usable en dev/local y como doble en tests).
- **Wiring**: token `CACHE` provisto por factory en `app.module` (crea el `Redis` desde `REDIS_URL`, con listener de `error` para no crashear si Redis está caído). `docker-compose`: servicio `redis:7-alpine` + `REDIS_URL` + `depends_on`.
- **Tests**: `InMemoryCache` con **fake timers** (`setSystemTime` + `advanceTimersByTime`) para TTL determinístico; `RedisCache` con **ioredis-mock** (serialización, TTL, `delByPrefix` vía scan). Golden-master del handler migrado a **test data builders** (`buildClub`/`buildCourt`/`buildSlot`) al volverse estrictos los modelos.
- Refs: ioredis — https://github.com/redis/ioredis · Redis SCAN — https://redis.io/docs/latest/commands/scan/ · Dragonfly — https://www.dragonflydb.io/

### Fase 3 — Cliente resiliente + rate limiting
- **`SlidingWindowRateLimiter`** (`src/infrastructure/rate-limit/`): limita a `limit` requests por ventana deslizante de 60s (default 50, headroom bajo el 60 de la mock). Se eligió **ventana deslizante** en vez de token-bucket porque **es el mismo modelo que usa la mock** (`mock/server.js:16-27` descuenta cada request 60s después): así **nunca la excedo por construcción**, y a la vez una búsqueda en frío puede hacer *burst* de sus ~24 requests (todas <50). Cola con dos niveles de prioridad (`high` búsquedas en vivo, `low` revalidaciones background) con **anti-starvation** (`highBurst`: cada N grants high, uno low). `acquire()` acepta **timeout** para no colgar indefinidamente. (Los eventos entrantes no cuentan contra ese límite; sólo cuentan mis requests salientes a la mock.)
- **`CachingAlquilaTuCanchaClient`** (`src/infrastructure/clients/`): decorador que implementa el mismo puerto `AlquilaTuCanchaClient` y envuelve al HTTP real. Por cada método:
  - **read-through** con envelope `{ value, storedAt }` en cache (TTL de retención = `staleTtlSeconds`, 7 días).
  - **stale-while-revalidate**: si `age < freshTtl` (60s) sirve fresco; si `age >= freshTtl` sirve *stale al instante* y dispara revalidación en background (prioridad `low`).
  - **fallback-to-stale**: la revalidación que falla no pisa el cache → se sigue sirviendo lo viejo. Un cold-miss que falla en todos los intentos devuelve `[]` (degradar > romper).
  - **single-flight**: `inFlight` por clave → misses concurrentes colapsan en una sola llamada upstream.
  - **timeout** por request y **retry** sólo en cold-miss foreground (default 1; el background no reintenta para no gastar budget).
  - **tolerante a Redis caído**: `get`/`set` envueltos → si el cache falla, se va a upstream igual.
- **Fix de fragilidad del baseline**: `HTTPAlquilaTuCanchaClient` ahora mapea **404 → `[]`** (courts/slots vacíos ya no rompen la búsqueda entera). Otros errores (5xx/red/timeout) se propagan para que el decorador aplique stale/fallback.
- **Wiring**: `ALQUILA_TU_CANCHA_CLIENT` pasa a ser el decorador (factory que inyecta el HTTP real + `CACHE` + `SlidingWindowRateLimiter`). Todo parametrizable por env (`ATC_MAX_REQUESTS_PER_MINUTE`, `CACHE_FRESH_TTL_SECONDS`, `CACHE_STALE_TTL_SECONDS`, `ATC_REQUEST_TIMEOUT_MS`, `ATC_ACQUIRE_TIMEOUT_MS`, `CACHE_TIMEOUT_MS`, `CACHE_L1_TTL_SECONDS`, `ATC_MAX_RETRIES`).
- **Tests**: `SlidingWindowRateLimiter` (espera por ventana + prioridad + fairness + timeout de acquire, fake timers); decorador (cold-miss+cache, single-flight, SWR con revalidación background, fallback-to-stale, fallback vacío); HTTP client (404 → `[]`, propaga 5xx). Builders de test extraídos a `test/builders.ts` (reusados por varios specs; excluidos del build por `tsconfig.build.json`).
- Refs: RFC 5861 (SWR) — https://www.rfc-editor.org/rfc/rfc5861 · sliding window rate limiting — https://blog.cloudflare.com/counting-things-a-lot-of-different-things/ · single-flight (Go) — https://pkg.go.dev/golang.org/x/sync/singleflight

### Fase 3 — Hardening tras code-review (alto esfuerzo)
Un code-review multi-agente sobre la Fase 3 encontró varios defectos reales del rate-limiter/cache; se resolvieron antes de commitear:
- **Rate limiter 2x el límite**: el token-bucket arrancaba lleno (50) + refill 50/min → hasta ~100 req en el primer minuto. **Reemplazado por `SlidingWindowRateLimiter`** que acota a ≤50 en cualquier ventana de 60s por construcción.
- **`acquire()` sin timeout** → un request podía colgar indefinidamente en la cola. Ahora `acquire()` tiene deadline (`ATC_ACQUIRE_TIMEOUT_MS`); si expira, el request degrada a stale/vacío.
- **Cache sin timeout**: `get`/`set` se envuelven con `withDeadline` (`CACHE_TIMEOUT_MS`, default 1s) → si Redis está lento, se cae rápido a upstream en vez de sumar latencia.
- **`NaN` de env**: `envNumber()` valida con `Number.isFinite` → un valor no numérico ya no produce un limiter en busy-loop.
- **Timeout no abortaba el request**: ahora cada intento usa `AbortController` (propagado al puerto como `signal?` y de ahí a axios); al vencer, se aborta y **no** se dispara un retry concurrente (retry sólo en errores no-timeout).
- **Starvation de baja prioridad**: el drain del limiter garantiza que las revalidaciones background pasen periódicamente (`highBurst`).
- **Resiliencia Redis caído / `InMemoryCache` sin usar** → **capa L1+L2** (`LayeredCache`): L1 in-memory (TTL corto, default 10s) delante de L2 Redis. Si Redis cae, L1 sigue sirviendo dentro del proceso; los hits de L1 ni tocan Redis (latencia mínima). Esto además pone en uso real el `InMemoryCache` (antes sólo test).
- Nota: la invalidación por eventos (los eventos publican pero ningún handler invalida aún) y la paralelización del handler son, respectivamente, **Fase 5** y **Fase 4** — no bugs, sino trabajo pendiente del plan.
- Refs: cache aside / layered cache — https://learn.microsoft.com/azure/architecture/patterns/cache-aside · AbortController (Node) — https://nodejs.org/api/globals.html#class-abortcontroller

### Fase 4 — Handler óptimo (paralelización)
- `GetAvailabilityHandler` pasa de fan-out **secuencial** (N+1 en serie) a **paralelo** con `Promise.all` anidado: todas las canchas de todos los clubes, y todos los slots de cada cancha, se disparan concurrentemente. `Promise.all` + `map` **preservan el orden**, así que la salida es idéntica a la secuencial (lo prueba el golden-master de Fase 1).
- La concurrencia real la acota el **rate-limiter del cliente** (ventana deslizante), no el handler: éste sólo dispara las requests y el limiter las encola/gobierna respetando el 60/min. Así, en frío, la latencia pasa de ~suma de latencias a ~la del camino más lento posible bajo el presupuesto de rate.
- **Tests**: golden-master confirma equivalencia (misma salida, mismo orden); dos tests nuevos de paralelismo verifican que `getCourts` de todos los clubes (y `getAvailableSlots` de todas las canchas) se invocan concurrentemente (todas las llamadas ocurren antes de que resuelva la primera).
- Refs: Promise.all — https://developer.mozilla.org/docs/Web/JavaScript/Reference/Global_Objects/Promise/all

### Fase 5 — Invalidación de cache por eventos
Los eventos ya llegaban al `EventBus` pero ningún handler tocaba el cache (hallazgo #1 del code-review). Se agregaron/completaron los handlers:
- **`SlotAvailabilityChangedHandler`** (`@EventsHandler(SlotBookedEvent, SlotAvailableEvent)`): un `booking_created`/`booking_cancelled` invalida los slots de esa cancha.
- **`CourtUpdatedHandler`** (nuevo): `court_updated` (`name`/`attributes`, sólo estático) invalida la lista de canchas del club (`courts:{clubId}`).
- **`ClubUpdatedHandler`** (completado, antes sólo logueaba): invalida la info estática del club (`clubs:` prefix) y, **sólo si `fields` incluye `openhours`**, también la disponibilidad del club (`slots:{clubId}:`), porque el horario afecta qué slots hay.
- Registrados los tres en `app.module`.

**Decisión — invalidación de slots por prefijo de cancha (todas las fechas):** el evento de booking trae `slot.datetime` con la fecha cruda de la data (`2022-08-20`), que **nunca coincide** con las fechas de consulta (próximos 7 días) que uso como clave. Además la mock **reutiliza el mismo objeto slot entre fechas** (marca `booked` y reescribe el `datetime` al leer), así que un booking afecta la disponibilidad de **todas** las fechas cacheadas de esa cancha. Por eso se invalida por prefijo `slots:{clubId}:{courtId}:` (el `:` final evita falsos positivos entre ids como `1` y `11`).

**Decisión — invalidar (delete) vs. marcar stale:** se eligió **borrar** las claves afectadas (freshness garantizada: la próxima búsqueda re-consulta y trae dato fresco). Trade-off: si justo tras invalidar una clave la mock está caída, esa porción devuelve vacío en vez de stale (el resto del response sigue sirviéndose del cache). Se prioriza la frescura (objetivo central) sobre ese caso borde raro; una alternativa (marcar stale conservando el valor para SWR) requeriría extender el puerto para enumerar claves por prefijo — queda como iteración futura.

**Arquitectura:** se movió `cache-keys` a `domain/ports/` para que los event handlers (dominio) no dependan de `infrastructure/` (se mantiene la regla hexagonal: dominio no importa infraestructura).

**Tests:** unitarios por handler (booking invalida la cancha; court invalida sólo estático; club con/sin `openhours`) + un test de **integración** que publica por el `EventBus` real y verifica que el handler invalida el cache.
- Refs: cache invalidation — https://martinfowler.com/bliki/TwoHardThings.html · NestJS CQRS events — https://docs.nestjs.com/recipes/cqrs#events

### Fase 6 — E2E + cierre
- **E2E con supertest** (`test/search.e2e-spec.ts`, `test/events.e2e-spec.ts`) sobre el stack HTTP real (Fastify + controllers + CQRS + cache + cliente), con el cliente HTTP interno y el cache **fakeados** (in-memory) vía `overrideProvider` — **sin depender de la mock en `:4000` ni de `/test`**. Cubren: `GET /search` (body correcto + 2ª búsqueda desde cache, verificando 1 sola llamada upstream), validación `400`, `POST /events` (invalida y la siguiente `/search` lo refleja) y body inválido `400`. Helper compartido en `test/e2e-app.ts`.
- **Contract test provisto conservado pero gateado** (`test/app.e2e-spec.ts`): corre sólo con `RUN_E2E_MOCK=1` (requiere la mock real levantada). Usa `/test` únicamente como **oráculo de comprobación** (permitido por el README), nunca para resolver.
- **Cobertura**: lógica de negocio bien cubierta (handlers de dominio 100%, rate-limiter ~98%, cache/cliente ~85%). `app.module`/`main`/controllers figuran bajos porque la cobertura se mide con la config unit (`src`); se ejercitan por los e2e (config aparte).
- Refs: NestJS e2e testing — https://docs.nestjs.com/fundamentals/testing#end-to-end-testing

## Cómo correr y verificar

```bash
# Todo en Docker (api :3000 + mock :4000 + redis :6379)
docker-compose up

# Tests (host: nvm use 16.17.0 && corepack enable)
yarn test          # unit (48)
yarn test:e2e      # e2e con fakes (search + events); el contract test se saltea
yarn test:cov      # cobertura

# Contract test opcional contra la mock real (requiere docker-compose up)
RUN_E2E_MOCK=1 yarn test:e2e

# Prueba manual
curl "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2022-08-25"
# Comprobación (solo verificación, no parte de la solución):
curl "localhost:4000/test?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2022-08-25"
```

## Supuestos y hallazgos

- **Verificación end-to-end (Docker):** `docker compose up` (api + mock + redis) + `curl`. `/search` en frío ~4.5s, cache hit ~6ms, e invalidación por evento confirmada en vivo (la clave `slots:{club}:{court}:{fecha}` desaparece de Redis tras un `POST /events`).
- **`/search` vs `/test` — el flag `booked`:** coinciden en **toda la disponibilidad** (mismos slots por cancha). La única diferencia byte-a-byte es el campo interno **`booked`**: el endpoint real `GET /slots` lo **borra** (`booked: undefined`), mientras que `/test` lo **conserva** (`booked: false` en slots que fueron cancelados). Construyo desde `/slots` (el endpoint permitido), así que correctamente **no** lo expongo; reproducirlo sería inventar data que `/slots` no entrega y es redundante (un slot en `available` no está reservado). → **No es un bug: es una inconsistencia entre dos endpoints de la propia mock.**
- **Node 16.17.0 (EOL):** versión fijada por el challenge. El base image arrastra CVEs conocidos (Node 16 sin soporte); fuera de alcance porque corregirlo implicaría cambiar la versión pineada.
- **Fix de build (Dockerfile):** el tag flotante `node:16.17-alpine` derivó a 16.17.1 y `node:16.7-alpine` (typo) a 16.7.x; ambos rompían `yarn` por `engines.node = "16.17.0"` exacto. Se ancló a `node:16.17.0-alpine` en los tres stages.

## Próximos pasos / futuras iteraciones
- Warm-up proactivo de `placeId`s calientes / refresh programado.
- Métricas: hit ratio, budget usado, edad del stale servido.
- Circuit breaker ante mock caída sostenida.

## Referencias / técnicas investigadas

Recursos consultados durante la resolución (además de los `Refs:` inline de cada fase).

**NestJS (documentación oficial)**
- Testing (unit + e2e, `Test.createTestingModule`, `overrideProvider`) — https://docs.nestjs.com/fundamentals/testing
- CQRS (QueryBus/EventBus, handlers) — https://docs.nestjs.com/recipes/cqrs
- Custom providers (`useFactory`, tokens de inyección) — https://docs.nestjs.com/fundamentals/custom-providers
- Módulos y providers — https://docs.nestjs.com/modules
- Performance / Fastify adapter — https://docs.nestjs.com/techniques/performance
- Validación (pipes) — https://docs.nestjs.com/techniques/validation

**Patrones de cache y resiliencia**
- Cache-Aside (Azure Architecture) — https://learn.microsoft.com/azure/architecture/patterns/cache-aside
- Stale-While-Revalidate / stale-if-error (RFC 5861) — https://www.rfc-editor.org/rfc/rfc5861
- SWR aplicado (web.dev) — https://web.dev/articles/stale-while-revalidate
- "Cache invalidation" (Fowler, TwoHardThings) — https://martinfowler.com/bliki/TwoHardThings.html

**Rate limiting y concurrencia**
- Token bucket — https://en.wikipedia.org/wiki/Token_bucket
- Sliding window counter (Cloudflare) — https://blog.cloudflare.com/counting-things-a-lot-of-different-things/
- Rate limiters en práctica (Stripe) — https://stripe.com/blog/rate-limiters
- Single-flight (Go x/sync) — https://pkg.go.dev/golang.org/x/sync/singleflight
- AbortController (Node) — https://nodejs.org/api/globals.html#class-abortcontroller

**Testing**
- Jest timer mocks (fake timers) — https://jestjs.io/docs/timer-mocks
- jest-when — https://github.com/timkindberg/jest-when
- Characterization tests (Feathers) — https://en.wikipedia.org/wiki/Characterization_test
- Golden master / approval testing — https://approvaltests.com/
- The Practical Test Pyramid (Fowler) — https://martinfowler.com/articles/practical-test-pyramid.html
- SuperTest — https://github.com/ladjs/supertest

**Redis / infraestructura**
- ioredis — https://github.com/redis/ioredis
- Redis SCAN (borrado por patrón sin bloquear) — https://redis.io/docs/latest/commands/scan/
- Dragonfly (alternativa wire-compatible a Redis) — https://www.dragonflydb.io/

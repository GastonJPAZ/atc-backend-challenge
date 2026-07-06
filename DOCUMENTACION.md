# ATC Backend Challenge — Solución

Optimización del servicio de disponibilidad de canchas. El endpoint `/search` pasó de tardar alrededor de 18 segundos, y caerse con poco tráfico, a responder en unos 17 milisegundos leyendo de un cache que se mantiene caliente y actualizado por su cuenta, y que sigue funcionando aunque se caigan el mock, la API o Redis.


## Resumen

- `/search` ya no llama al mock en cada request: lee de un cache.
- El cache se mantiene actualizado con los eventos que emite el mock.
- Un proceso de precarga (*warm-up*) carga los próximos 7 días y elimina el arranque en frío.
- Un limitador de tasa respeta el límite de 60 solicitudes por minuto del mock.
- Estrategia *stale-while-revalidate*: nunca bloquea al usuario; sirve lo que tiene y refresca por detrás.
- Cache en dos niveles (memoria + Redis): rápido, persistente y tolerante a fallos.
- 24 tests en verde, arquitectura hexagonal respetada y la API mock sin modificar.



## Cómo correr

```bash
docker compose up --build
```

```bash
curl -w "\nHTTP %{http_code} - %{time_total}s\n" "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2026-07-05"
```

La suite de pruebas se corre con:

```bash
yarn test
```


## Cómo funciona

El sistema tiene dos caminos bien diferenciados, el de lectura, que es el que recorre la búsqueda de un usuario, y el de escritura, que mantiene el cache al día por detrás.

En el camino de lectura, una petición `GET /search` entra por el `SearchController`, que la deriva al `GetAvailabilityHandler`. Ese manejador no llama al mock le pide los datos al cache, que primero los busca en la memoria (primer nivel) y, si no están allí, en Redis (segundo nivel). La respuesta se entrega de inmediato con lo que haya, sin bloquear al usuario, si algún dato está vencido, su actualización se dispara aparte, en segundo plano.

En el camino de escritura, que siempre ocurre fuera de la búsqueda, participan dos actores. Por un lado, el mock notifica sus cambios mediante peticiones `POST /events`, que el `EventsController` convierte en eventos internos, los manejadores correspondientes reaccionan invalidando en el cache únicamente lo que cambió. Por otro lado, el `WarmupService` precarga de forma periódica la disponibilidad de los próximos siete días. En ambos casos, las llamadas reales al mock salen a través del cliente HTTP, que es el único punto donde se aplica el limitador de tasa.

Una búsqueda es, entonces, una simple lectura de cache, y el mock solo se contacta por detrás. Todo se apoya en la arquitectura hexagonal que el proyecto ya proponía, el dominio depende de puertos (`AlquilaTuCanchaClient`, `AvailabilityCache`, `CacheStore`) y las implementaciones concretas viven en la capa de infraestructura. Esa separación fue, precisamente, lo que permitió incorporar Redis más tarde sin tocar la lógica.



## Decisiones de diseño

### Cache como decorador

El cache (`CachedAlquilaTuCanchaClient`) implementa el mismo puerto que el cliente HTTP y lo envuelve. De este modo, el manejador de búsquedas no cambia, sigue pidiéndole los datos a la misma interfaz, pero ahora las respuestas se resuelven desde memoria. Se eligió el patrón decorador justamente porque permite añadir el comportamiento de cacheo sin alterar la lógica de negocio. El efecto fue muy rápido una segunda búsqueda idéntica bajó de 18 segundos a unos 6 milisegundos y, al resolverse desde el cache, dejó de consumir el cupo de solicitudes del mock.

### Invalidar en lugar de recalcular

Los manejadores de eventos no calculan disponibilidad ni llaman al mock, se limitan a marcar como vencido lo que cambió. Una reserva o cancelación invalida la disponibilidad de la cancha afectada, la actualización de una cancha invalida el listado de canchas de su club, por tratarse de datos estáticos que no afectan la disponibilidad, y la actualización de un club invalida su información general y, solo cuando el cambio involucra el horario de apertura, también su disponibilidad. La reconsulta ocurre más tarde, ya sea en la siguiente lectura o durante la precarga. Así, la llegada de eventos no consume el cupo del mock ni genera ráfagas de tráfico, en línea con la sugerencia del enunciado de reconsultar la disponibilidad por cancha y fecha en vez de reimplementar su lógica.

### Servir mientras se revalida

Como el mock emite eventos con frecuencia, en la práctica siempre hay entradas recién invalidadas. En lugar de ir a buscar el dato al mock en medio de la búsqueda lo que bloquearía al usuario, el cache devuelve de inmediato lo que tiene, aunque esté algo desactualizado, y dispara su actualización en segundo plano. Solo se espera al mock cuando no hay absolutamente nada que devolver. Esta estrategia traduce de manera directa el principio del enunciado según el cual es preferible entregar resultados desactualizados antes que no entregar nada.

### Precarga y limitación de tasa

El warm-up recorre las zonas, los clubes, las canchas y la disponibilidad de los próximos 7 días, y deja el cache caliente, eliminando el costo del arranque en frío. El limitador de tasa, por su parte, se ubica en el cliente HTTP, es decir, en el punto exacto donde se contacta al mock, gracias a esa ubicación, solo se regulan las llamadas reales al mock, mientras que las lecturas resueltas desde el cache no consumen cupo alguno, y el límite de 60 solicitudes por minuto se respeta de forma global. El intervalo de la precarga es propio y configurable, independiente de la frecuencia con la que el mock emite sus eventos.

### Almacenamiento intercambiable

El cache no sabe dónde se guardan físicamente los datos, eso queda detrás de la interfaz `CacheStore`. Existen tres implementaciones de esa interfaz memoria, Redis y el cache de dos niveles y se elige una u otra por configuración. Toda la lógica del cache es una sola, común a cualquier backend, lo que evita duplicaciones y facilitó incorporar la persistencia como una pieza más.

### Redis y cache en dos niveles

Redis aporta persistencia, de modo que el cache sobrevive a los reinicios, y habilita compartirlo entre varias instancias. Para que su eventual caída no se convirtiera en un punto único de falla, el `LayeredCacheStore` coloca la memoria (L1) por delante y Redis (L2) por detrás, si Redis deja de responder, la memoria sigue sirviendo, si una instancia se reinicia y pierde su memoria, Redis la vuelve a calentar. Un detalle importante es que no se utiliza el mecanismo de expiración nativo de Redis, que borraría la clave, ya que la estrategia de servir mientras se revalida necesita conservar el valor anterior, el vencimiento continúa gestionándose desde la lógica de la aplicación.



## Pruebas y resiliencia

El sistema se degrada de forma controlada y nunca pierde información, dado que la fuente de verdad última es siempre el mock. Cada escenario se probó a mano deteniendo el servicio correspondiente. Si el mock está caído, la búsqueda responde igual con los datos cacheados, y los refrescos que fallan no interrumpen el servicio. Si la API se reinicia, no pierde el cache, porque este reside en Redis, y al volver responde con rapidez sin necesidad de reconstruirlo. Si es Redis el que se reinicia, recupera sus datos gracias a la persistencia en disco. Si Redis está caído durante un lapso, la aplicación sigue sirviendo desde la memoria local, sin errores para el usuario. El único caso en el que no hay respuesta es aquel en que no queda ninguna pieza en pie.

```bash
# parar un servicio y volver a consultar: debe seguir respondiendo HTTP 200
docker compose stop mock      # sirve del cache
docker compose stop redis     # sirve de memoria (L1)
docker compose restart api    # vuelve caliente desde Redis
docker compose start <svc>    # reactivar
```

El proyecto pasó de una única prueba a 24, distribuidas en 7 conjuntos, todas en verde. Verifican que el manejador de búsquedas componga correctamente la respuesta, que cada manejador de eventos invalide exactamente lo que corresponde, que el cache entregue los datos vigentes, sirva los vencidos mientras los revalida y conserve el último valor conocido ante la caída del mock, que el limitador de tasa respete la separación mínima entre llamadas, que la precarga recorra todo el universo de datos y tolere fallos sin abortar, que el almacenamiento en Redis guarde, recupere e invalide correctamente, y que el cache de dos niveles siga sirviendo desde la memoria cuando Redis no está disponible. Además de estas pruebas, cada etapa se validó ejecutando la aplicación real en contenedores.



## Cumplimiento del enunciado

La solución satisface los objetivos centrales, responde con rapidez porque las búsquedas se resuelven desde el cache, soporta tráfico elevado porque esas búsquedas no golpean al mock ni consumen su cupo, y mantiene la información actualizada mediante la invalidación por eventos y el refresco en segundo plano.

En cuanto a las reglas particulares, la API mock no se modificó en ningún momento, lo cual puede comprobarse observando que el control de versiones no registra cambios sobre ella, únicamente se la leyó para comprender su comportamiento. Se asumió la ventana de siete días y la precarga cubre exactamente ese rango. Se contempló que el mock pudiera estar caído en todo momento, sirviendo el último dato conocido. Se privilegió devolver resultados desactualizados antes que no devolver nada, principio que está en el centro de la estrategia de servir mientras se revalida. Se aprovechó la libertad de modificar el `docker-compose.yml` para incorporar Redis. Los eventos no reimplementan la lógica de disponibilidad, sino que se limitan a invalidar. Y el endpoint de comprobación `/test` no se utilizó hecho verificable en que no aparece referenciado en el código, sino que se lo tuvo únicamente como referencia del resultado esperado.



## Referencias

- Arquitectura Hexagonal (Ports & Adapters) — https://alistair.cockburn.us/hexagonal-architecture/
- Patrón Decorator — https://refactoring.guru/design-patterns/decorator
- Patrón Cache-Aside — https://learn.microsoft.com/azure/architecture/patterns/cache-aside
- Stale-While-Revalidate (Cache-Control) — https://developer.mozilla.org/docs/Web/HTTP/Headers/Cache-Control
- Rate limiting — https://redis.io/glossary/rate-limiting/
- NestJS Custom Providers — https://docs.nestjs.com/fundamentals/custom-providers
- NestJS CQRS — https://docs.nestjs.com/recipes/cqrs
- Persistencia de Redis — https://redis.io/docs/management/persistence/
- ioredis — https://github.com/redis/ioredis



## Trabajo futuro

Quedan identificadas varias líneas de mejora que se apoyan en las abstracciones ya construidas y no requerirían alterar la lógica central. En un escenario con múltiples instancias convendría propagar las invalidaciones del primer nivel de cache mediante un mecanismo de publicación y suscripción, para que todas reaccionen a un mismo evento. Durante el arranque en frío sería deseable priorizar las búsquedas de los usuarios por sobre la precarga, de modo que la primera consulta no compita por el cupo del mock. También resultaría útil agrupar las solicitudes concurrentes de un mismo dato para evitar consultas duplicadas, e incorporar métricas de observabilidad sobre la tasa de aciertos del cache, las latencias y la salud de Redis. Finalmente, para tolerar la caída del propio Redis a gran escala, correspondería desplegarlo en una configuración de alta disponibilidad.



## Archivos creados y modificados

Para dejar registro del alcance del cambio, se listan a continuación los archivos, agrupados por responsabilidad.

**Creados**

- `src/infrastructure/cache/cache-store.ts` — interfaz del almacenamiento del cache.
- `src/infrastructure/cache/in-memory-cache.store.ts` — backend en memoria.
- `src/infrastructure/cache/redis-cache.store.ts` — backend en Redis.
- `src/infrastructure/cache/layered-cache.store.ts` — cache en dos niveles (memoria + Redis).
- `src/infrastructure/cache/cache-store.factory.ts` — selección del backend por configuración.
- `src/infrastructure/clients/cached-alquila-tu-cancha.client.ts` — decorador con cache (stale-while-revalidate) sobre el cliente HTTP.
- `src/infrastructure/rate-limiter.ts` — limitador de tasa por gap mínimo.
- `src/infrastructure/services/warmup.service.ts` — precarga y mantenimiento del cache.
- `src/domain/ports/availability-cache.ts` — puerto de invalidación del cache.
- `src/domain/handlers/slots-changed.handler.ts` — reacciona a reservas y cancelaciones.
- `src/domain/handlers/court-updated.handler.ts` — reacciona a la actualización de canchas.
- Pruebas: `cached-alquila-tu-cancha.client.spec.ts`, `layered-cache.store.spec.ts`, `redis-cache.store.spec.ts`, `rate-limiter.spec.ts`, `warmup.service.spec.ts` y `event-handlers.spec.ts`.
- `DOCUMENTACION.md` — este documento.

**Modificados**

- `src/domain/model/club.ts` y `src/domain/model/court.ts` — se completaron los modelos con los campos reales del mock.
- `src/domain/ports/aquila-tu-cancha.client.ts` — se agregó `getZones()` al puerto.
- `src/infrastructure/clients/http-alquila-tu-cancha.client.ts` — se agregó `getZones()` y el limitador de tasa.
- `src/domain/handlers/club-updated.handler.ts` — pasó de solo registrar en el log a invalidar el cache.
- `src/domain/handlers/get-availability.handler.spec.ts` — se ajustó el doble de prueba al nuevo puerto.
- `src/app.module.ts` — cableado de los nuevos componentes.
- `Dockerfile` — unificación de la versión de Node entre las etapas.
- `docker-compose.yml` — incorporación del servicio de Redis con persistencia a disco.
- `package.json` y `yarn.lock` — dependencia `ioredis`.



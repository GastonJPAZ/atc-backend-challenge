# Optimización del servicio de disponibilidad (ATC)

Optimicé `GET /search` para que responda rápido, con datos frescos, soportando alto tráfico y degradando con elegancia si la mock (fuente de verdad) está caída — respetando la arquitectura hexagonal + CQRS (Command Query Responsibility Segregation) existente.

## El problema

`GET /search` hacía un fan-out **secuencial N+1** (1 request de clubs + N de courts + N·M de slots, todo en serie) contra una API mock lenta y con **rate limit global de 60 req/min**. Con pocos clubes ya tardaba ~18s por búsqueda, reventaba el límite con poco tráfico, y fallaba por completo si la mock estaba caída.

## La solución

- **Cache en capas: L1 in-memory + L2 Redis**, detrás de un puerto de dominio, con *stale-while-revalidate* y *fallback* a datos viejos.
- **Invalidación por eventos**: los eventos de la mock (booking / club / court) invalidan **sólo lo afectado**, manteniendo los datos frescos sin gastar el rate limit.
- **Fan-out paralelo** en el handler (`Promise.all`), acotado por el rate limiter y no por el bucle.
- **Rate limiter propio (ventana deslizante)** que replica la ventana móvil de 60/min de la mock → **nunca la excede por construcción**.
- **Degradación elegante**: nunca respondo 500; si la mock cae, sirvo lo último conocido.
- **Tests**: 48 unit + 5 e2e deterministas (verifico que la salida no cambió tras optimizar) y un contract test opcional.

Respeté la arquitectura **hexagonal + CQRS**: los cambios entran por el puerto `AlquilaTuCanchaClient` (vía un decorador), un `CachePort` de dominio y los *event handlers* de CQRS.

## Técnicas investigadas

Recursos que consulté y qué tomé de cada uno.

**Sliding window rate limiting (Cloudflare)** — https://blog.cloudflare.com/counting-things-a-lot-of-different-things/
El artículo compara algoritmos de rate limiting; me quedé con el de ventana deslizante porque es el mismo modelo que usa la mock (cuenta las requests de los últimos 60s, con decaimiento por request). Al replicarlo del lado del cliente, garantizo por construcción no superar nunca su límite de 60/min.

**Stale-while-revalidate (RFC 5861)** — https://www.rfc-editor.org/rfc/rfc5861
Define las extensiones de `Cache-Control` `stale-while-revalidate` y `stale-if-error`. Tomé el patrón: servir la copia cacheada al instante y revalidar en segundo plano, y ante un fallo del origen seguir devolviendo lo viejo. Es la base de que `/search` responda rápido y degrade con elegancia si la mock cae.

**Cache-aside + cache en capas (Azure Architecture Center)** — https://learn.microsoft.com/azure/architecture/patterns/cache-aside
Tomé el patrón cache-aside (leer del cache y, en un miss, ir al origen y poblarlo) y la idea de capas: un L1 en memoria del proceso delante de un L2 compartido (Redis). Lo dejé detrás de un puerto de dominio para poder cambiar el backend de cache sin tocar la lógica.

**CQRS en NestJS (documentación oficial)** — https://docs.nestjs.com/recipes/cqrs
Muestra cómo separar queries y eventos con `QueryBus`/`EventBus` y sus handlers. La usé para respetar la arquitectura existente: la búsqueda va por el `QueryBus`, y los eventos de la mock se procesan con `EventHandlers` que invalidan el cache afectado.

**Testing en NestJS (documentación oficial)** — https://docs.nestjs.com/fundamentals/testing
Tomé `Test.createTestingModule` y `overrideProvider` para armar los tests e2e reemplazando el cliente HTTP y el cache por fakes, de modo que corren sin depender de la mock ni de Redis. También el patrón de e2e con SuperTest sobre el adapter de Fastify.

## Antes vs. Ahora

| Aspecto | Antes | Ahora |
|---|---|---|
| Latencia `/search` (zona con 7 clubs) | ~18s (fan-out secuencial) | **~6 ms** cacheado · ~4.5s en frío |
| Requests a la mock por búsqueda | ~24 en serie | **0** si está cacheado |
| Búsquedas concurrentes | 3 casi simultáneas → **429** (24 req c/u) | miles/min desde cache |
| Mock caída | **error** | sirve último dato conocido (stale) |
| Datos actualizados | nada reacciona a los eventos | invalidación por eventos |
| Rate limit hacia la mock | sin control → 429 | ventana deslizante **< 60/min** |
| Tests | 1 unit + 1 e2e (dependía de la mock) | 48 unit + 5 e2e deterministas |

## Cómo correr

```bash
docker compose up      # api :3000 + mock :4000 + redis :6379
yarn test              # 48 unit
yarn test:e2e          # e2e (search + events)
```

```bash
curl "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2022-08-25"
```

## Supuestos y notas

- **Node 16.17.0** (fijado por el challenge). Anclé la imagen Docker a esa versión exacta para que el build sea reproducible.
- **`/search` coincide con `/test`** en toda la disponibilidad; la única diferencia es un flag interno (`booked`) que el endpoint real `/slots` no expone (por eso no lo reproduzco).

## Próximos pasos

Estas mejoras quedan **fuera del alcance pedido por el challenge**; las dejo anotadas como posibles iteraciones a tener en cuenta en un entorno productivo:

- **Warm-up proactivo de zonas calientes** — precargar el cache de los `placeId` más consultados al arrancar (o con un job periódico), para que ni siquiera la primera búsqueda de una zona popular pague la latencia en frío (~4.5s). Hoy ese costo se paga una sola vez por zona, hasta que el cache se llena.
- **Métricas y observabilidad** — exponer indicadores para monitorear el sistema en producción: *hit ratio* (qué proporción de búsquedas se sirve desde el cache sin tocar la mock) y *edad del dato stale servido* (cuán desactualizado está lo que devuelvo al degradar). Permitiría ajustar los TTL con datos reales en vez de estimados.
- **Circuit breaker ante caída sostenida de la mock** — si la mock falla de forma repetida, "abrir el circuito" y dejar de intentar llamarla por un período (sirviendo directo del cache), reintentando cada tanto. Evita desperdiciar timeouts y presupuesto de rate limit contra un origen que ya se sabe caído, y acelera la respuesta en ese escenario.

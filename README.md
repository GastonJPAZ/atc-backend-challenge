## Intro

Bienvenido/a al desafío técnico de ATC. Este proyecto simula un servicio de búsqueda de disponibilidad de canchas,
el cuál está tardando mucho y no tolera gran cantidad de solicitudes por minuto. 

El objetivo de este desafío es optimizar el servicio para que responda lo más rápido posible, con información actualizada
y que soporte altos niveles de tráfico.

## El proyecto

El servicio de disponibilidad devuelve, a partir de un [Place Id](https://developers.google.com/maps/documentation/places/web-service/place-id) y fecha, todos los clubes de la zona, con sus respectivos atributos, canchas y disponibilidad. Ejemplos de respuestas se encuentran dentro de `mock/data/`.

El proyecto consta de dos partes

1. La API principal, sobre la que hay que trabajar y que está desarrollada en [NestJS](https://github.com/nestjs/nest) adaptada a una Arquitectura Hexagonal.
2. Una API mock, desarrollada en JS vanilla y que **no** debe ser modificada

La API mock es la fuente de verdad y a su vez nuestro cuello de botella. Los endpoints que expone son

- `GET /zones`: Lista todas las zones donde tenemos clubes
- `GET /clubs?placeId`: Lista los clubes por zona
- `GET /clubs/:id`: Detalla un club
- `GET /clubs/:id/courts`: Lista las canchas de un club
- `GET /clubs/:id/courts/:id`: Detalla una cancha de un club
- `GET /clubs/:id/courts/:id/slots?date`: Lista la disponibilidad una cancha para una fecha en particular

> Estos endpoints tienen un latencia alta y la API en general tiene un límite de 60 solicitudes por minuto.


A su vez, la API mock tiene la capacidad de avisar a la API principal cada vez que ocurren modificaciones. Los eventos posibles son los siguientes

- Se ocupa un lugar (`booking_created`)
- Se libera un lugar (`booking_cancelled`)
- Se actualiza un club (`club_updated`)
- Se actualiza una cancha (`court_updated`)

En algunos casos, estos eventos modifican la disponibilidad de la cancha.
Por ejemplo, cuando se ocupa un lugar en la cancha 140 el 25 de Agosto a las 10:30, la disponibilidad para esa fecha debe ser actualizada.
Lo mismo ocurre cuando se libera un lugar.

En otros casos, los eventos no modifican las disponibilidad de la cancha, pero sí la información estática. Por ejemplo, si se cambia el nombre
de la cancha 140, el servicio debe reflejar el nuevo nombre

**Atención**: cuando se actualiza un club, dependiendo de los atributos a actualizar, puede que modifique o no la disponibilidad. Hay un atributo
especial llamado `open_hours` que refleja el horario de apertura y cierre de los complejos según el día de la semana, si este cambia, puede afectar la disponibilidad. El resto de los atributos no modifican la disponibilidad


> Un evento al azar ocurre cada 10 segundos. Durante el desarrollo se puede modificar el intervalo a gusto a través de la variable
> de entorno `EVENT_INTERVAL_SECONDS`, pero la solución debe funcionar independientemente del valor

## Resolviendo el challenge

### Correr el proyecto

Clonar el repositorio e instalar las dependencias con

```bash
$ yarn
```

El proyecto se puede levantar con `docker-compose` o desde el host como lo indica la documentación de [NestJS](https://docs.nestjs.com/).
Nota: Si se corre desde el host también hay que correr en paralelo la API mock.

La versión de node utilizada se encuentra definida en el `package.json` y en `.nvmrc` en caso de que uses `nvm`.

### Modificar

Los puntos de entrada y salida de la API ya están desarrollados, aunque se espera que se le hagan modificaciones

1. `AlquilaTuCanchaClient`: donde se hace la comunicación desde la API principal a la API mock
2. `EventsController`: donde se reciben los eventos desde la API mock
2. `SearchController`: donde se inicia la consulta de disponibilidad (la lógica se encuentra en `GetAvailabilityHandler`)

Requests de ejemplo

```bash
DATE=$(date +%F)
curl "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=$DATE"
curl "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=$DATE"
```


### Entregar

El método de entrega es a través de un pull request a este repositorio.

1. [Hacer un fork](https://help.github.com/articles/fork-a-repo/) de este repositorio
2. [Crear un pull request](https://help.github.com/articles/creating-a-pull-request-from-a-fork/)
3. En la descripción del pull request se aprecia documentar decisiones, investigaciones, supociones o iteraciones futuras

Las consultas se pueden hacer por privado o creando un issue en este repositorio


Qué vamos a evaluar? La idea es que este desafío se asemeje lo máximo posible a una tarea del día a día, por eso proveemos un proyecto con una aplicación ya configurada y lista para modificar. Esto significa que

- Se espera que se agreguen tests que comprueben el correcto funcionamiento de lo desarrollado
- Se espera que se entienda y se respete la arquitectura de la aplicación
- Si se decide investigar técnicas y/o patrones para resolver este problema, está perfecto y nos gustaría saber los links consultados
- Son bienvenidas las consultas, como en cualquier equipo resolvemos las cosas juntos
- En caso de falta de tiempo o no se sepa como resolver alguna cuestión en particular, se valora la priorización para atacar lo más importante y documentar lo que faltaría y como lo resolverían


## Reglas y tips

- No se puede modificar la API mock para resolver el desafío
- Asumir que sólo se recibirán consultas para fechas dentro de los próximos 7 días
- Asumir que la API mock puede estar caída en todo momento
- Es preferible devolver resultados desactualizados que no devolver nada
- Se puede modificar el `docker-compose.yml` para agregar cualquier dependencia que se necesite
- No hace falta implementar lógica de disponibilidad al reaccionar a los eventos, siempre se puede consultar la disponibilidad actualizada a la API mock por cancha y fecha 
- A modo de comprobación hay un endpoint en la API mock (`/test?placeId&date`) que devuelve la disponibilidad como debería ser devuelta por la API principal
- No se puede usar el endpoint de test de la API mock para resolver el desafío

## Solución implementada

La solución reduce el fan-out hacia la API mock y agrega mecanismos de resiliencia sin mover lógica de negocio a los controllers. El diseño mantiene la inversión de dependencias de la arquitectura hexagonal: los handlers dependen de puertos del dominio y `AppModule` conecta esos puertos con adaptadores concretos.

### Flujo de una búsqueda

```mermaid
flowchart LR
    HTTP["GET /search"] --> SC["SearchController"]
    SC --> QB["QueryBus"]
    QB --> GH["GetAvailabilityHandler"]
    GH --> RD["RequestDeduplicator"]
    RD --> CA["Cache-aside"]
    CA --> RC["Redis cache"]
    CA --> CLIENT["AlquilaTuCanchaClient"]
    CLIENT --> CB["Circuit breaker"]
    CB --> RL["Rate limiter Redis"]
    RL --> MOCK["API mock"]
```

1. `SearchController` valida `placeId` y una fecha comprendida entre hoy y hoy + 6 días.
2. `GetAvailabilityHandler` agrupa búsquedas concurrentes por `search:{placeId}:{date}`.
3. Para clubes, canchas y slots aplica cache-aside: consulta Redis y solamente llama al mock en un miss.
4. Las canchas de todos los clubes se consultan en paralelo; después se consultan en paralelo los slots de todas las canchas.
5. Toda llamada saliente atraviesa primero el circuit breaker y luego el rate limiter distribuido.
6. Si el mock falla, el handler busca una copia stale antes de propagar el error.

### Caché Redis

| Recurso | Clave fresh | TTL fresh | Clave stale |
| --- | --- | ---: | --- |
| Clubes | `clubs:{placeId}` | 3600 s | `clubs:{placeId}:stale` |
| Canchas | `courts:{clubId}` | 1800 s | `courts:{clubId}:stale` |
| Slots | `slots:{clubId}:{courtId}:{date}` | 300 s | `slots:{clubId}:{courtId}:{date}:stale` |

- Los TTL fresh reciben un jitter aleatorio de ±10% para evitar expiraciones masivas simultáneas.
- Las copias stale se conservan durante 7 días.
- Invalidar por eventos elimina solamente la copia fresh; nunca elimina stale.
- `club-place:{clubId}` mantiene el índice inverso necesario para refrescar la zona de un club.
- `club-courts:{clubId}` mantiene las canchas conocidas para invalidaciones por `openhours`.

### Protecciones de tráfico y fallos

#### Rate limiter

El adaptador Redis combina un token bucket de 55 requests por minuto con una guarda de ventana móvil de 55 requests. Ambos controles se ejecutan en un único script Lua:

- El estado es compartido por todas las instancias de la API.
- La operación de consultar y consumir cuota es atómica.
- Se usa `TIME` de Redis para evitar diferencias de reloj entre instancias.
- Si no hay cuota, la llamada espera el tiempo calculado y vuelve a intentar.
- El margen de 5 requests evita alcanzar el límite real de 60 rpm del mock.

#### Circuit breaker

- `CLOSED`: las llamadas pasan normalmente.
- `OPEN`: después de 5 fallos consecutivos, las llamadas se rechazan sin consumir cuota.
- `HALF_OPEN`: después de 30 segundos se permite una única llamada de prueba.
- Si la prueba funciona, vuelve a `CLOSED`; si falla, vuelve a `OPEN`.
- Un 404 de slots se interpreta como disponibilidad vacía y cuenta como respuesta exitosa.

#### Request coalescing

El adaptador en memoria conserva un `Map<string, Promise>` con las búsquedas en vuelo. Si varias requests usan el mismo `placeId` y fecha, todas esperan la primera Promise en lugar de multiplicar el fan-out. La entrada se elimina tanto al resolver como al rechazar.

La deduplicación es por instancia deliberadamente. Redis ya coordina el caché y el rate limit; una evolución multi-instancia podría agregar single-flight distribuido si el patrón de tráfico lo justificara.

### Actualización por eventos

El payload externo se valida y traduce a eventos internos. Los handlers contienen la lógica de actualización:

| Evento externo | Evento interno | Acción |
| --- | --- | --- |
| `booking_created` | `SlotBookedEvent` | Invalida slots de la cancha/fecha e intenta refrescarlos |
| `booking_cancelled` | `SlotAvailableEvent` | Invalida slots de la cancha/fecha e intenta refrescarlos |
| `court_updated` | `CourtUpdatedEvent` | Invalida las canchas del club e intenta refrescarlas |
| `club_updated` | `ClubUpdatedEvent` | Refresca los clubes de la zona; si cambia `openhours`, invalida slots de todas las canchas durante 7 días |

Aunque el README original menciona `open_hours`, el campo emitido por el mock y validado por la aplicación es `openhours`.

Todos los refreshes de eventos usan el mismo cliente protegido por circuit breaker y rate limiter. Si un refresh falla, la copia stale permanece disponible.

### Puertos y adaptadores

Puertos del dominio:

- `AlquilaTuCanchaClient`
- `AvailabilityCache`
- `RateLimiter`
- `CircuitBreaker`
- `RequestDeduplicator`

Adaptadores de infraestructura:

- `HTTPAlquilaTuCanchaClient`
- `RedisAvailabilityCache`
- `RedisRateLimiter`
- `InMemoryCircuitBreaker`
- `InMemoryRequestDeduplicator`

El wiring entre tokens y clases concretas se realiza exclusivamente en `AppModule`.

### Observabilidad

- `GET /metrics`: contadores de caché, rate limit, circuit breaker y deduplicación.
- `GET /metrics/log`: últimos 50 eventos operativos.
- `GET /dashboard`: dashboard HTML sin dependencias externas, actualizado cada 5 segundos.

Las métricas y el estado del circuit breaker son locales a cada instancia. Esta decisión evita agregar persistencia para datos operativos efímeros; en producción podrían exportarse a Prometheus/OpenTelemetry.

### Ejecución

Levantar API, mock y Redis desde cero:

```bash
docker compose up --build
```

En PowerShell, realizar una búsqueda con una fecha válida:

```powershell
$date = (Get-Date).ToString('yyyy-MM-dd')
Invoke-RestMethod -Uri "http://localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=$date"
```

Dashboard:

```text
http://localhost:3000/dashboard
```

Vaciar Redis para repetir una prueba con caché frío:

```bash
docker compose exec redis redis-cli FLUSHDB
```

Ejecutar verificaciones:

```bash
yarn test --runInBand
yarn test:e2e --runInBand
yarn build
```

Detener el proyecto:

```bash
docker compose down
```

### Resultados medidos

Los valores dependen del hardware y de la latencia aleatoria del mock, pero estas fueron las mediciones realizadas durante el desarrollo:

| Escenario | Antes | Después |
| --- | ---: | ---: |
| Zona chica, caché frío | ~9 s secuencial | 2.8 s paralelo |
| Zona chica, caché caliente | ~9 s | 0.028 s |
| Zona grande, caché frío | timeout superior a 60 s | 4.4 s paralelo |
| Zona grande, caché caliente | timeout superior a 60 s | 0.036 s |
| 10 búsquedas idénticas simultáneas | 10 ejecuciones completas | 1 ejecución compartida |

### Decisiones y trade-offs

- Redis se eligió porque el caché y la cuota deben compartirse entre instancias; un caché puramente local duplicaría llamadas y tendría datos inconsistentes.
- Stale-if-error favorece disponibilidad sobre frescura, como pide el challenge.
- La paralelización reduce latencia, mientras el rate limiter controla la presión total sobre el mock.
- El circuit breaker está en memoria porque su estado se reconstruye rápidamente y no necesita consistencia global estricta.
- El coalescing está en memoria porque resuelve el burst dentro de cada instancia con bajo costo.
- El dashboard y las métricas se incluyeron para hacer observables los mecanismos de resiliencia; no participan de la lógica de disponibilidad.

Como mejoras futuras se podrían agregar métricas exportables, healthchecks de Redis, tests de integración del script Lua y coalescing distribuido para despliegues con muchas réplicas.

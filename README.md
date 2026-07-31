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
3. `SearchController`: donde se inicia la consulta de disponibilidad (la lógica se encuentra en `GetAvailabilityHandler`)

Requests de ejemplo

```bash
curl "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2022-08-25"
curl "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2022-08-25"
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

---

---

# Solución — Iván Bazán

> Todo lo que está por encima de esta línea es el enunciado original, sin modificar.
> Los comentarios que documentan una decisión propia empiezan con `Agregado por Iván Bazán`, y
> todo archivo agregado o modificado lleva al menos uno.

## Resultados

| Métrica                                | Antes         | Después                                  |
| -------------------------------------- | ------------- | ---------------------------------------- |
| `/search` en frío                      | **18 113 ms** | **5 023 ms**                             |
| `/search` en caliente                  | —             | **8.7 ms** (≈5 ms del lado del servidor) |
| Requests al mock por búsqueda caliente | 24            | **0**                                    |
| `/search` con el upstream caído        | 500           | **200** (datos cacheados)                |
| Tests                                  | 1             | **148** (126 unit + 22 e2e)              |

Búsqueda caliente **≈2 000× más rápida** que el baseline. Con 24 requests por búsqueda y un límite
de 60/min, el techo era de **2 búsquedas frías por minuto**; con caché, las búsquedas repetidas no
consumen presupuesto.

## Cómo correrlo

### 1. Levantar la aplicación (Docker)

```bash
docker compose up --build
```

Levanta tres servicios: `api` (:3000), `mock` (:4000) y `redis` (:6379). No hace falta instalar
nada a mano — la imagen ya trae todas las dependencias, incluidas las de desarrollo.

```bash
curl "localhost:3000/search?placeId=ChIJW9fXNZNTtpURV6VYAumGQOw&date=2022-08-19"
```

> **Si ya tenías el proyecto corriendo de antes**, hace falta además renovar el volumen anónimo:
>
> ```bash
> docker compose up -d --build --renew-anon-volumes api
> ```
>
> `docker-compose.yml` monta un volumen anónimo en `/usr/src/app/node_modules` para que el bind
> mount del host no pise las dependencias del contenedor. Ese volumen **sobrevive a la recreación
> del contenedor**, así que tras agregar una dependencia nueva docker sigue montando el
> `node_modules` viejo por encima del de la imagen. El síntoma engaña: `nest start --watch` mantiene
> corriendo el último build exitoso, así que la API responde 200 mientras sirve código anterior.
> En un clon nuevo esto no pasa, porque el volumen todavía no existe.

### 2. Correr los tests (desde el host)

Los tests corren **desde el host**, no dentro del contenedor, por dos razones estructurales:
`test/app.e2e-spec.ts` (el spec provisto, que se dejó intacto) tiene `http://localhost:4000`
hardcodeado, que dentro del contenedor `api` no resuelve al mock; y el `globalSetup` necesita el
CLI de docker para preparar los servicios.

```bash
yarn install     # una sola vez
yarn test        # unit — 126 tests, ~9 s
yarn test:e2e    # e2e  — 22 tests, ~36 s (levanta y prepara los contenedores solo)
```

Sin flags: el `.yarnrc` del proyecto desactiva el chequeo de `engines`. Sin eso, `package.json`
declara Node **16.17.0** exacto y yarn aborta —al instalar **y al correr scripts**— en cualquier host
con otra versión. El proyecto está verificado en Node 16.17 (dentro del contenedor) y en 25.2.1
(host). Si no tenés yarn: `npx yarn@1.22.22 install`.

**`yarn test:e2e` no requiere ningún paso manual previo**: `test/global-setup.ts` recrea `mock` y
`redis` y espera a que estén listos antes de la primera suite. El porqué está más abajo, en
"Dos bugs de la API mock".

## Arquitectura de la solución

La estrategia es **caché read-through como decorator del puerto**, para no tocar el dominio:

```
                         ALQUILA_TU_CANCHA_CLIENT
GetAvailabilityHandler ──────────┬──> CachingAlquilaTuCanchaClient
  (no sabe que existen            │        ├── CACHE_STORE ─────────> RedisCacheStore ──> redis
   ni el caché ni la              │        │
   capa de resiliencia)           │        └── ATC_UPSTREAM_CLIENT
                                  │                 └──> ResilientAlquilaTuCanchaClient
                                  │                          └── ATC_HTTP_CLIENT
                                  │                                └──> HTTPAlquilaTuCanchaClient ──> mock
                                  │
EventsController ──> EventBus ──> 4 handlers ──> CACHE_INVALIDATOR ──> IndexedCacheInvalidator
                                                                              │
                                                                         CACHE_STORE
```

**Por qué decorator y no caché dentro del handler:** el handler es dominio y no tiene por qué saber
que existe un caché. Implementando la misma interfaz, `GetAvailabilityHandler` no cambió ni una
línea al incorporar Redis, y la arquitectura hexagonal se mantiene intacta.

Esa decisión se cobró sola al agregar la resiliencia: intercalar una capa entera entre el caché y el
HTTP costó **un archivo nuevo y tres líneas en `app.module`**, sin tocar ninguna de las dos puntas.

### Qué se hizo, en orden

1. **Robustez del client** — 404 traducido a lista vacía (el mock responde 404 cuando un club no
   tiene canchas o una cancha no tiene slots; antes eso tumbaba la búsqueda entera con un 500),
   timeout por request, y un error de dominio (`AtcUpstreamError`) para que el `AxiosError` crudo no
   se filtre fuera de infraestructura. Modelos `Club` y `Court` completados.
2. **Paralelización del fan-out** — el handler iba en serie: 1 `/clubs` (3 s) + 7 `/courts` (1 s c/u)
   - 16 `/slots` (0,5 s c/u) = 18 s. Ahora va en paralelo con concurrencia acotada a 8 mediante un
     semáforo propio (`src/shared/concurrency/limiter.ts`). 18,1 s → 5,0 s.
3. **Caché read-through con Redis** — decorator con single-flight (deduplicación de requests
   idénticos concurrentes), cacheo de resultados vacíos, y TTL en toda clave.
4. **Invalidación por eventos** — los cuatro eventos ahora invalidan exactamente lo que corresponde.
5. **Resiliencia** — rate limiter, retry con backoff y jitter, circuit breaker y fallback a stale.
   Con el upstream caído, `/search` responde con datos cacheados en vez de 500.

### Resiliencia frente al upstream

Tres primitivas puras en `src/shared/resilience/`, todas con reloj inyectable, compuestas por
`ResilientAlquilaTuCanchaClient`. Como vive **entre el caché y el HTTP**, sólo raciona el tráfico
que el caché no pudo resolver — que es exactamente el que hay que racionar.

| Pieza                | Configuración                        | Por qué así                                                                                                                                                                                                                                         |
| -------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Token bucket**     | ráfaga 24, reposición 30/min         | En cualquier ventana de 60 s consume como máximo `ráfaga + reposición`. Con `24 + 30 = 54` quedan 6 requests de margen bajo el límite de 60. La ráfaga es exactamente el fan-out de una búsqueda fría, así que una búsqueda aislada no se ralentiza |
| **Retry**            | 3 intentos, base 200 ms, full jitter | Sólo transitorios (429, 5xx, red). Un 4xx determinista no se reintenta: la respuesta no va a cambiar y cada intento cuesta presupuesto que por el Bug B no se recupera                                                                              |
| **Circuit breaker**  | umbral 5, enfriamiento 30 s          | Corta la sangría de timeouts, que ocupan slots de concurrencia y tokens sin devolver nada                                                                                                                                                           |
| **Fallback a stale** | retención 24 h                       | Si el fetch falla y hay un valor vencido, se sirve. Implementa la regla del enunciado _"es preferible devolver resultados desactualizados que no devolver nada"_                                                                                    |

**El orden de composición es `retry( breaker( limiter( request ) ) )`, y no es arbitrario.** El orden
intuitivo —`breaker( retry( ... ) )`— se implementó primero y se descartó por una medición: con el
breaker afuera, su chequeo ocurre una sola vez por operación, así que las 24 llamadas de un fan-out
lo atraviesan **en el mismo instante**, todas con el circuito todavía cerrado. Con el mock caído eso
dio **48 s** para una búsqueda. Con el breaker adentro del retry el chequeo ocurre por intento, y
apenas se alcanza el umbral el resto corta sin gastar tokens: **13 s**.

Medición final con el upstream caído y el circuito ya abierto:

```
búsqueda #1 → HTTP 200 en 8,2 s     (le tocó la sonda de reapertura)
búsqueda #2 → HTTP 200 en 0,010 s
búsqueda #3 → HTTP 200 en 0,015 s
```

De ahí sale el enfriamiento de 30 s: la sonda que reabre el circuito **la paga un usuario real**,
que espera el timeout completo (8 s) antes de recibir su respuesta stale. Con un enfriamiento de
10 s casi la mitad de las búsquedas cargaba ese costo.

**Lo que cubre y lo que no.** Frescura vencida + upstream caído ⇒ sirve stale. Clave **invalidada
por un evento** + upstream caído ⇒ sigue siendo 500, porque la invalidación borra la clave y no
queda nada que servir. Cómo cerrarlo está en _Mejoras futuras_.

### Claves y TTL

Cada valor cacheado se guarda en un sobre `{ v, f }`: el valor y hasta cuándo se lo considera
**fresco**. Eso separa dos conceptos que en un caché ingenuo se confunden:

- **Frescura** (dentro del valor) — hasta cuándo sirve sin volver a preguntar.
- **Retención** (el TTL de Redis) — hasta cuándo se **conserva** una vez vencido, por si el upstream
  se cae y hay que servirlo como stale.

| Clave                                   | Contenido     | Frescura | Retención |
| --------------------------------------- | ------------- | -------- | --------- |
| `clubs:{placeId}`                       | `Club[]`      | 3600 s   | 24 h      |
| `courts:{clubId}`                       | `Court[]`     | 3600 s   | 24 h      |
| `slots:{clubId}:{courtId}:{YYYY-MM-DD}` | `Slot[]`      | **60 s** | 24 h      |
| `idx:club-place:{clubId}`               | `placeId`     | —        | 48 h      |
| `idx:court-ids:{clubId}`                | `number[]`    | —        | 48 h      |
| `idx:slot-dates:{clubId}:{courtId}`     | SET de fechas | —        | 48 h      |

Cuatro decisiones detrás de esta tabla:

- **Los estáticos viven mucho más que los slots.** En el mock, `club_updated` y `court_updated` sólo
  emiten el evento sin mutar datos; la disponibilidad, en cambio, cambia con cada `booking_*`.
- **Toda clave lleva TTL, sin excepción.** Los eventos son fire-and-forget: si nuestra API está caída
  el mock loguea el error y sigue, y ese evento se pierde para siempre. El TTL es la última red.
- **La retención sobrevive a la frescura.** Si fuera al revés, el valor se borraría antes de vencer y
  el fallback a stale nunca tendría nada que servir.
- **Los índices viven más que la retención de los datos que indexan.** Si `idx:slot-dates` venciera
  antes que una clave `slots:` todavía presente, la invalidación perdería de vista esa fecha. Hay
  tests que fijan los dos invariantes.

Que la retención sea de 24 h puede parecer mucho, pero sólo se usa cuando el upstream no responde:
ante esa disyuntiva, el enunciado es explícito en que servir datos viejos es preferible a no
responder.

Todas las claves se construyen en **un único módulo** (`src/infrastructure/cache/cache-keys.ts`),
importado tanto por el decorator que las escribe como por el invalidador que las borra. No es
ceremonia: la causa raíz de casi todo bug de invalidación es que el que escribe la clave y el que la
borra la arman por separado, y cuando divergen el `del` apunta a una clave inexistente — Redis no
falla, no hay log, y el síntoma aparece mucho después como datos desactualizados sin causa visible.

### Invalidación por evento

| Evento                                  | Invalida                                                    | No toca                                               |
| --------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| `booking_created` / `booking_cancelled` | los slots de esa cancha en **todas** las fechas cacheadas   | estáticos                                             |
| `court_updated`                         | `courts:{clubId}`                                           | slots (`name`/`attributes` no afectan disponibilidad) |
| `club_updated` **con** `openhours`      | `clubs:{placeId}` + slots de **todas** las canchas del club | —                                                     |
| `club_updated` **sin** `openhours`      | sólo `clubs:{placeId}`                                      | slots                                                 |
| cualquiera con `fields: []`             | nada (no-op explícito)                                      | —                                                     |

**Por qué los `booking_*` no usan la fecha del evento.** Es el punto menos obvio de la solución y
está sostenido por tres hechos verificados contra el mock:

1. **El evento nunca trae una fecha que un usuario consulte.** El mock manda el objeto crudo de
   `court.available`, fechado `2022-08-20`; la fecha del usuario se inyecta recién al _leer_
   (`mock/data/index.js:103` hace un `replace` sobre `datetime`). Derivar la clave de `slot.datetime`
   borraría una clave vacía y dejaría el caché real desactualizado hasta el TTL.
2. **Una sola fecha no alcanzaría igual.** `court.available` es un único array compartido y `booked`
   es un flag sobre ese objeto: el mock no guarda disponibilidad por fecha. Reservar un slot baja el
   conteo de **todas** las fechas a la vez. Como `/test` usa el mismo filtro, el oráculo se comporta
   igual y el caché tiene que reproducirlo.
3. **Enumerar `hoy … hoy+7` tampoco alcanza.** El enunciado habilita ese supuesto, pero el e2e
   provisto consulta `2022-08-19`, fuera de esa ventana: esa clave quedaría stale.

Por eso se invalidan las fechas que `idx:slot-dates` dice que existen: ni de menos ni de más, en
O(fechas cacheadas) y sin `SCAN`. Si el índice falta (por ejemplo si Redis lo desalojó por presión de
memoria), se cae a enumerar 8 días como respaldo.

## Dos bugs de la API mock

Ambos verificados por experimento sobre el mock corriendo, no por lectura del código. No son
problemas de la solución, pero condicionan cómo se mide y cómo se testea.

**A — el oráculo `/test` se autoenvenena con el uptime.** `/test` (`mock/data/index.js:46-53`) hace
`{...slot}` sin limpiar la clave `booked`, mientras `/slots` (`index.js:100-104`) sí la limpia con
`booked: undefined`, que la serialización JSON descarta. Los datos crudos no traen la clave, pero en
cuanto un `booking_cancelled` pone `slot.booked = false`, ese slot sigue pasando el filtro
`!slot.booked` y `/test` empieza a emitir `"booked": false` de forma permanente — algo que `/search`
nunca puede reproducir. Medido sobre un mock con 17 minutos de uptime: 203 slots, 2 divergentes,
30 bytes de diferencia = 2 × `,"booked":false`.

Consecuencia: **el e2e provisto no puede pasar sobre un mock con horas encima, con el código que
sea.** Por eso el `globalSetup` recrea el mock antes de cada corrida.

**B — cada 429 cuesta presupuesto para siempre.** En `mock/server.js:16-29`, `request_count++` corre
para toda request, pero el `setTimeout(60s).then(() => request_count--)` sólo se agenda en el camino
aceptado: el 429 retorna antes. Cada request rechazada consume un token **de forma permanente**, así
que el presupuesto efectivo es `60 − total_429s_históricos`. Tras 60 rechazos acumulados el mock
devuelve 429 a todo hasta que se lo reinicie.

Esto convierte al rate limiter (ver _Mejoras futuras_) de mitigación en requisito de supervivencia, y
explica por qué el margen propuesto es conservador.

**Un tercer factor de rojo espurio, que no es un bug:** con `EVENT_INTERVAL_SECONDS: 10` y una
búsqueda en frío de 18 s, entre 1 y 2 `booking_*` caen **dentro** de la búsqueda: `/search` compone
su respuesta cancha por cancha mientras el mock muta por debajo, y `/test` —consultado después— ya ve
otro estado. Por eso el `globalSetup` recrea el mock con `EVENT_INTERVAL_SECONDS=600`: recrear el
contenedor reinicia el `setInterval`, y con la corrida completa durando ~19 s el primer evento nunca
llega a dispararse. No es probabilístico, es determinista.

## Testing

```
126 unit tests (11 suites)  — sin I/O, milisegundos
 22 e2e   tests (5 suites)  — contra mock y Redis reales
```

| Suite                                 | Qué verifica                                              |
| ------------------------------------- | --------------------------------------------------------- |
| `test/app.e2e-spec.ts`                | **el provisto, intacto** — igualdad exacta contra `/test` |
| `test/availability.e2e-spec.ts`       | lo mismo ignorando `booked`, más la búsqueda caliente     |
| `test/atc-client.e2e-spec.ts`         | 404 y timeout contra el mock real                         |
| `test/redis-cache.e2e-spec.ts`        | el adaptador de Redis: TTL real, SET, serialización       |
| `test/cache-invalidation.e2e-spec.ts` | `POST /events` → EventBus → handler → invalidador → Redis |

**Por qué hay dos specs de correctitud.** El provisto se dejó sin tocar como referencia, pero por el
Bug A sólo pasa contra un mock recién reiniciado. El propio compara lo mismo ignorando la clave
`booked`, así que sirve de gate sin depender del uptime del mock.

`cache-invalidation.e2e-spec.ts` merece una mención: atraviesa la app entera y es el único test que
puede detectar **un handler correcto pero no registrado en `app.module`** — un bug que pasa todos sus
unit tests y no invalida nada en producción.

Reglas de higiene aplicadas: **ningún `sleep()`**. Donde hay que esperar, se espera por un hecho
observable (una promesa diferida, una condición con tope) y no por una duración. Los TTL se prueban
con reloj inyectable. Medir tiempo sólo se hace en una aserción de todo el conjunto: la de la
búsqueda caliente, donde la diferencia es de tres órdenes de magnitud.

## Supuestos

- **Un `clubId` pertenece a un único `placeId`.** Es lo que hace seguro que `idx:club-place` guarde un
  solo valor. Verificado: los clubes de los dos `placeId` de `mock/data` son disjuntos
  (166/555/679/643/623/598/578 contra 137/609/742).
- **`court_updated` y `club_updated` sin `openhours` no afectan la disponibilidad**, según lo que
  indica el enunciado.
- **Las consultas caen dentro de los próximos 7 días**, según el enunciado — pero la invalidación
  deliberadamente **no** depende de ese supuesto (ver hecho 3 más arriba).
- **`getClubs` no traduce 404 a lista vacía**, a diferencia de `getCourts` y `getAvailableSlots`. El
  mock devuelve 200 con `[]` para un `placeId` inexistente, así que un 404 ahí sería una anomalía real
  y enmascararla escondería un problema en vez de resolverlo.

## Notas de entorno

- **Node.** `package.json` y `.nvmrc` fijan 16.17.0 exacto, y yarn valida `engines` tanto al instalar
  como **al correr scripts**: en cualquier host con otra versión, `yarn test` aborta antes de ejecutar
  nada. Se agregó un `.yarnrc` con `--ignore-engines true` para que los comandos documentados
  funcionen tal cual, dejando `engines` y `.nvmrc` intactos como declaración de la versión de
  referencia. Verificado en Node 16.17 (contenedor) y 25.2.1 (host).
- **El e2e usa `forceExit`.** El spec provisto `app.e2e-spec.ts` no cierra la app que crea, y desde
  que ésa sostiene una conexión a Redis el worker de Jest no termina: los tests pasan y el proceso
  queda colgado. Como ese spec se entrega intacto, se usa el mecanismo que Jest provee para el caso.
  Las demás suites liberan sus recursos; `jest --config ./test/jest-e2e.json --detectOpenHandles` no
  reporta ningún handle.
- **`ioredis` está fijado en 5.3.2.** Las versiones más nuevas usan `import { type X }` en sus
  typings, sintaxis que requiere TypeScript 4.5+, y el proyecto está en 4.3.5. Se prefirió fijar el
  driver antes que cambiar el compilador del proyecto.
- **El `Dockerfile` tiene versiones de Node inconsistentes entre stages**: `node:16.17-alpine` en
  `development` y `node:16.7-alpine` en `build` y `production`. Viene así del repositorio original y
  sólo afecta a los targets que no se usan en desarrollo, pero conviene unificarlo.
- **Instalar siempre con yarn, nunca con npm.** `npm install` reescribe `yarn.lock` (~1900 líneas),
  cambia `registry.yarnpkg.com` por `registry.npmjs.org` y borra los hashes de integridad.

## Mejoras futuras

El sistema cumple los objetivos del desafío y está endurecido contra un upstream hostil. Esto es lo
que seguiría, en orden de valor, con dónde iría cada cosa.

### 1. Que la invalidación degrade a stale en vez de borrar

**Estado actual:** el fallback a stale cubre el caso frecuente —frescura vencida y upstream caído—
pero no el de una clave **invalidada por un evento**: la invalidación hace `del`, así que no queda
nada que servir y `/search` vuelve a devolver 500 si el upstream tampoco responde.

**Qué falta:** que invalidar marque la entrada como vencida (`f = 0`) conservando el valor, en vez de
borrarla. La próxima búsqueda igual va al upstream por ser stale; la diferencia aparece sólo cuando
ese upstream falla, que es justo donde hoy queda el hueco.

**Dónde:** una operación nueva en el puerto `CacheStore` (algo como `markStale(key)`), consumida por
`IndexedCacheInvalidator`. Hacerlo con un `get` + `set` desde el invalidador sería más simple pero
introduce una carrera y cuesta dos round-trips.

**Por qué no está:** se optó deliberadamente por el alcance más chico. Cerrar este hueco toca el
contrato del puerto y el invalidador, que es código sensible y recién estabilizado.

### 2. Que la sonda del circuit breaker no la pague un usuario

**El problema, medido:** cumplido el enfriamiento, el circuito deja pasar una sonda hacia el upstream.
Esa sonda es una request real de un usuario, que espera el timeout completo (8 s) antes de recibir su
respuesta stale. Se ve claramente en la medición de la sección de resiliencia: una búsqueda de 8,2 s
entre búsquedas de 10 ms.

**Mitigación actual:** un enfriamiento de 30 s, bastante mayor que el timeout, para que la proporción
de búsquedas afectadas sea baja.

**Solución completa:** sondear en segundo plano con un timeout corto y sólo cerrar el circuito cuando
la sonda tenga éxito. Ninguna request de usuario paga el descubrimiento.

**Por qué no está:** agrega una tarea periódica y su ciclo de vida al servicio. La mitigación por
configuración cubre el caso con una fracción del costo.

### 3. Contador de generación por clave (race de read-through)

**El problema:** una `/search` que hizo el fetch upstream _antes_ de que llegue un evento puede
escribir su resultado _después_ del `del`, resucitando el valor viejo y dejándolo vivo todo el TTL. La
ventana es la duración de un fetch (0,5–3 s).

**Mitigación actual:** la frescura corta de slots (60 s) acota el daño.

**Reproducido en vivo:** con una búsqueda fría en vuelo (5 s) se emitió un `booking_created` a los
2 s. La invalidación borró la clave y la búsqueda la reescribió después con el valor que había traído
antes del evento. El resultado quedó desactualizado durante los 60 s completos de frescura, y se
corrigió solo al vencer.

**Solución completa:** un contador de generación por clave (`INCR` al invalidar); el decorator sólo
escribe si la generación no cambió desde que arrancó el fetch. Es un `CAS` sobre la escritura de
caché.

**Por qué no está:** la ventana es chica y la frescura la acota. Vale la pena medir la frecuencia real
antes de pagar la complejidad.

### 4. Observabilidad

**Qué falta:** métricas de _hit rate_ por tipo de clave, latencia p50/p95/p99 discriminando frío de
caliente, contador de invalidaciones por tipo de evento, tokens disponibles en el bucket y tiempo con
el circuito abierto. Hoy el diagnóstico depende de leer logs.

Sin el hit rate no hay forma de justificar un ajuste de frescura con datos, y sin la ocupación del
bucket no hay forma de calibrar el rate limiter salvo por la aritmética del peor caso.

### 5. Otras ideas evaluadas y descartadas

- **Warmer proactivo** (refrescar el caché en segundo plano antes de que venza): descartado porque
  gastaría presupuesto del rate limit en datos que quizá nadie pida. Con 60 req/min y 24 requests por
  búsqueda, el presupuesto se reserva para demanda real. Se vuelve atractivo si aparece un patrón
  claro de consultas repetidas.
- **Single-flight distribuido** (con lock en Redis): el actual es por proceso, así que con varias
  instancias de la API cada una haría su propio fetch. Con N instancias el ahorro pasa de N a 1
  request, pero agrega un lock distribuido —y sus modos de fallo— al camino crítico de lectura. Se
  justifica recién al escalar horizontalmente.
- **Cachear la respuesta completa de `/search`** en vez de por entidad: sería más rápido, pero
  cualquier evento invalidaría la búsqueda entera en lugar de una cancha. La granularidad actual es la
  que permite que un `booking_created` cueste re-consultar una sola clave.

## Patrones aplicados

- **Decorator** sobre el puerto, para agregar caché sin tocar el dominio.
- **Read-through cache** con TTL por tipo de dato.
- **Single-flight / request coalescing**, para evitar estampidas contra el upstream.
- **Índices inversos**, para que la invalidación sea determinista y no requiera `SCAN`.
- **Semáforo con concurrencia acotada** para el fan-out.
- **Token bucket** para acotar el consumo agregado del upstream.
- **Exponential backoff con full jitter** en los reintentos.
- **Circuit breaker** de tres estados con reapertura por sonda.
- **Stale-while-error**: servir lo cacheado vencido cuando el origen no responde.

Referencias canónicas de las tres últimas: [Timeouts, retries and backoff with jitter (Amazon
Builders' Library)](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
y [CircuitBreaker, Martin Fowler](https://martinfowler.com/bliki/CircuitBreaker.html).

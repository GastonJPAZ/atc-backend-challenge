# Proceso de trabajo — ATC Backend Challenge

> Este documento cuenta **cómo** se trabajó y **por qué** se decidió lo que se decidió.
> El detalle técnico de la solución (claves, TTL, comandos, mejoras futuras) está en el `README.md`.

---

## 1. Diagnóstico antes de tocar código

Primera decisión del proceso: **no escribir una línea hasta entender y medir el problema**. El
enunciado dice "está tardando mucho", pero optimizar sin baseline es adivinar.

| Problema            | Dónde                              | Efecto                                                            |
| ------------------- | ---------------------------------- | ----------------------------------------------------------------- |
| Fan-out secuencial  | `get-availability.handler.ts`      | 24 requests en serie: 3s + 7×1s + 16×0,5s                         |
| Sin caché           | no existía                         | cada búsqueda repega al upstream lento                            |
| 404 no manejado     | `http-alquila-tu-cancha.client.ts` | una cancha sin slots tumbaba la búsqueda entera                   |
| Sin resiliencia     | mismo client                       | mock caído o 429 ⇒ 500                                            |
| Eventos al vacío    | `events.controller.ts`             | los cuatro se publicaban, sólo uno se escuchaba (y sólo logueaba) |
| Modelos incompletos | `model/club.ts`, `model/court.ts`  | `// TODO: fill`                                                   |

**Baseline medido:** `/search` en frío **18 113 ms**, 24 requests al mock. Con el límite de 60/min,
el techo real eran **2 búsquedas frías por minuto**.

Ese número fijó la prioridad: el problema no era código lento, era la **cantidad de llamadas**.

---

## 2. El orden de trabajo, y su lógica

```
Fase 0  →  Fase 1  →  Fase 2  →  Fase 3  →  Fase 5  →  Fase 4
red de     dejar de   latencia   caché      frescura   resiliencia
seguridad  romper
```

El criterio fue **que cada fase deje el sistema en un estado verificable**, en lugar de avanzar en
paralelo y depurar todo junto al final:

- **Fase 0 primero**, porque sin un gate confiable no hay forma de saber si un cambio mejoró o rompió.
- **Fase 1 antes de optimizar**, porque paralelizar código que tira 500 sólo hace que falle más
  rápido. Primero correcto, después veloz.
- **Fase 2 antes que la 3.** El orden alternativo (caché primero, por su mayor impacto) tenía un
  costo: la Fase 3 sin la 5 deja el gate en rojo por diseño. Poner la paralelización antes mantuvo el
  gate verde más tiempo y dio un salto de latencia inmediato.
- **Fase 5 inmediatamente después de la 3**, porque un caché sin invalidación es deuda, no una mejora.
- **Fase 4 al final** por dos razones: sus cuatro piezas se sostienen entre sí —media Fase 4 es peor
  que ninguna— y todas se apoyan en el caché, que tiene que existir antes para tener qué servir
  cuando el upstream no responde.

---

## 3. Las fases

### Fase 0 — Red de seguridad y baseline

|                  |                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------- |
| **Objetivo**     | Poder afirmar "esto no rompió nada" con evidencia                                             |
| **Decisión**     | Dos specs e2e: el provisto **intacto** como referencia, y uno propio inmune a un bug del mock |
| **Herramientas** | Jest + `globalSetup`, Docker Compose                                                          |
| **Arquitectura** | No la toca; habilita todo lo demás                                                            |

El trabajo grande fue **automatizar la preparación del entorno**. El gate exigía un protocolo manual
—reiniciar el mock, bajar la frecuencia de eventos— que un revisor no tiene por qué conocer. Se movió
a `test/global-setup.ts`: `yarn test:e2e` prepara los contenedores solo.

Efecto secundario valioso: automatizarlo **convirtió fallos intermitentes en fallos reproducibles**.
Un test que fallaba una de cada dos veces pasó a fallar siempre o nunca.

### Fase 1 — Robustez del client

|                    |                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------ |
| **Objetivo**       | Dejar de devolver 500 ante casos normales                                                  |
| **Decisión clave** | El 404 del mock es **semántica, no error**: significa "no hay canchas/slots" ⇒ lista vacía |
| **Herramientas**   | Axios (ya presente), tipos del dominio                                                     |
| **Arquitectura**   | **Refuerza** el límite de capa                                                             |

La segunda decisión pesa más de lo que parece: se introdujo `AtcUpstreamError` para que el
`AxiosError` crudo no cruce al dominio. Sin eso, el dominio queda acoplado a la librería HTTP y
cambiar de cliente obliga a tocar código de negocio.

Se resistió aplicar la misma regla a `getClubs`: ahí el mock devuelve 200 con `[]`, así que un 404
sería una anomalía real y traducirla escondería un problema en lugar de resolverlo.

### Fase 2 — Paralelizar el fan-out

|                    |                                                     |
| ------------------ | --------------------------------------------------- |
| **Objetivo**       | Latencia                                            |
| **Decisión clave** | Dos etapas secuenciales, **no** anidadas            |
| **Herramientas**   | Semáforo propio (~25 líneas), sin dependencia nueva |
| **Arquitectura**   | Cambia sólo el handler; contrato de salida idéntico |

Lo intuitivo era anidar: por cada club, pedir sus canchas y adentro sus slots. **Eso es un deadlock
esperando a pasar**: si cada club retiene un permiso mientras espera los de sus canchas, y los clubes
llegan a ocupar el límite, no queda ninguno libre y nadie avanza. Lo perverso es que _funciona_ con
pocos clubes y se cuelga cuando crecen los datos.

Con dos etapas —todas las canchas, después todos los slots— nadie retiene un permiso mientras espera
otro. La propiedad es **estructural**: no depende del valor del límite.

Segunda decisión: el limitador es **por búsqueda**, no por instancia. Uno compartido pondría a los
usuarios a hacer cola entre sí. Acotar el consumo agregado del upstream es responsabilidad de otra
capa (Fase 4), donde se conoce el límite real.

**Resultado: 18,1 s → 5,0 s.**

### Fase 3 — Caché read-through

|                    |                                                          |
| ------------------ | -------------------------------------------------------- |
| **Objetivo**       | Velocidad y alivio del rate limit                        |
| **Decisión clave** | **Decorator del puerto**, no caché dentro del handler    |
| **Herramientas**   | Redis + `ioredis`, módulo único de claves, single-flight |
| **Arquitectura**   | El handler **no cambió ni una línea**                    |

Esa última fila es la métrica de la decisión. Implementando la misma interfaz que el puerto,
`GetAvailabilityHandler` no se entera de que existe un caché. Meterlo adentro del handler habría sido
más rápido de escribir y habría mezclado infraestructura con lógica de negocio.

Dos cosas se acordaron _antes_ de escribir, no después:

- **Un único módulo constructor de claves.** La causa raíz de casi todo bug de invalidación es que
  quien escribe la clave y quien la borra la arman por separado; cuando divergen, el `del` apunta a
  una clave inexistente y **Redis no falla**. No hay excepción ni log, y el síntoma aparece fases
  más tarde.
- **Los tres índices se pueblan acá**, aunque los consuma la Fase 5. Dejarlos para después obligaba a
  volver a tocar el decorator.

**Resultado: búsqueda caliente en ~6 ms, con 0 llamadas al upstream.**

### Fase 5 — Invalidación por eventos

|                    |                                                           |
| ------------------ | --------------------------------------------------------- |
| **Objetivo**       | Frescura sin sacrificar el caché                          |
| **Decisión clave** | Los handlers expresan **intenciones**, no claves          |
| **Herramientas**   | Puerto `CACHE_INVALIDATOR`, los tres índices de la Fase 3 |
| **Arquitectura**   | El dominio sigue sin conocer Redis                        |

La decisión menos obvia: **los eventos de reserva no usan la fecha que traen**. Verificado contra el
mock, esa fecha viene del dato crudo y nunca coincide con una que un usuario consulte; usarla borraría
una clave vacía y dejaría la real desactualizada. Se invalidan las fechas que el índice dice que
existen.

Los handlers quedaron de tres líneas cada uno — señal de que la lógica está en el lugar correcto. La
alternativa (que cada handler armara sus claves) habría duplicado la resolución de índices en tres
lugares, reintroduciendo el bug que el módulo único evita.

**Resultado: tras un evento, la búsqueda se recompone en ~0,5 s** — sólo se reconsulta lo invalidado.

### Fase 4 — Resiliencia frente al upstream

| | |
| --- | --- |
| **Objetivo** | Que un upstream caído o saturado no se traduzca en errores al usuario |
| **Decisión clave** | Las cuatro piezas juntas, porque se sostienen entre sí |
| **Herramientas** | Token bucket, backoff con jitter y circuit breaker propios (reloj inyectable) |
| **Arquitectura** | Un archivo nuevo y tres líneas en `app.module` |

Esa última fila es la validación de la Fase 3: intercalar una capa entera entre el caché y el HTTP no
obligó a tocar ninguna de las dos puntas, porque la cadena ya estaba armada con tokens.

**Por qué las cuatro y no algunas:** un circuit breaker sin fallback a stale sólo cambia un error por
otro; un retry sin limiter puede empeorar la saturación. Media Fase 4 es peor que ninguna.

**La decisión más fina fue el orden de composición.** Lo intuitivo es `breaker( retry( limiter ) )`.
Se implementó así, se midió con el upstream caído, y dio **48 s** por búsqueda: con el breaker
afuera, su chequeo ocurre una sola vez por operación, así que las 24 llamadas del fan-out lo
atraviesan en el mismo instante con el circuito todavía cerrado y ninguna se beneficia del corte.
Invertido a `retry( breaker( limiter ) )` el chequeo ocurre por intento, y apenas se alcanza el
umbral el resto corta sin gastar tokens: **13 s**.

**Resultado: con el upstream caído, `/search` responde 200 con datos cacheados** en vez de 500.

---

## 4. Cómo se sostuvo la arquitectura

El proyecto es hexagonal, y eso se tomó como restricción de diseño, no como detalle. Tres reglas
aplicadas en todas las fases:

1. **Las capacidades nuevas entran como puertos, no como llamadas directas.** `CACHE_STORE` y
   `CACHE_INVALIDATOR` viven en `domain/ports/` junto al puerto que ya existía. El dominio nunca
   importa `ioredis`.
2. **Lo transversal y puro va a `shared/`.** El semáforo y la normalización de fechas no son lógica
   de negocio ni infraestructura; ponerlos en cualquiera de las dos habría mentido sobre qué son.
3. **Extender antes que duplicar.** `ClubUpdatedHandler` ya existía y sólo logueaba: se extendió. El
   `EventsController` ya publicaba los cuatro eventos: no se tocó, sólo se les dio quién escuchara.

La prueba de que funcionó: al incorporar Redis, el único archivo del dominio que cambió fue el que
tenía que cambiar. `GetAvailabilityHandler` quedó idéntico entre la Fase 2 y la Fase 5.

---

## 5. Estrategia de testing

```
126 unit  — sin I/O, milisegundos   → comportamiento
 22 e2e   — mock y Redis reales     → integración y cableado
```

Los unit prueban **qué hace** el código; los e2e prueban que **esté conectado**. Un handler correcto
pero no registrado en el módulo pasa todos sus unit tests y no hace nada en producción: sólo un e2e
que atraviese la app entera lo detecta.

Reglas de higiene sostenidas en todo el proyecto:

- **Ningún `sleep()`.** Donde hay que esperar, se espera por un hecho observable (una promesa
  diferida, una condición con tope), nunca por una duración.
- **Los TTL se prueban con reloj inyectable**, no dejando pasar el tiempo.
- **Las claves esperadas se construyen con el mismo módulo que las escribe.** Un test que las escribe
  a mano comete el mismo error de tipeo que el código y no detecta nada.
- **Medir tiempo sólo donde la diferencia es de órdenes de magnitud** (frío vs caliente). En el resto,
  medir latencia es una fuente de intermitencia.
- **Las primitivas que razonan sobre el tiempo llevan reloj inyectable.** Probar un backoff de 30
  segundos con el reloj real daría tests lentos e intermitentes; con el reloj falso, "pasó medio
  minuto" es una asignación.

---

## 6. Hallazgos del proceso

Cuatro cosas aparecieron trabajando y cambiaron decisiones:

**Dos bugs en la API mock.** El endpoint de verificación `/test` se contamina con el uptime del mock,
y sus respuestas 429 consumen presupuesto de forma permanente. Ninguno es del código propio, pero
definen cómo se mide y cómo se testea. Están documentados con evidencia en el README, porque explican
decisiones de testing que de otro modo parecen arbitrarias.

**Un caché que degradaba demasiado bien.** El decorator absorbe fallos de Redis y sigue contra el
upstream. Eso escondió que el caché **no estaba escribiendo nada** por un problema de conexión: todo
"funcionaba" y no se cacheaba. Lección: resiliencia sin observabilidad convierte un fallo ruidoso en
uno invisible.

**Una caída de Redis mataba la API.** Encontrado en la revisión final de punta a punta. La protección
existía en el camino de lectura pero faltaba en el de invalidación, que corre dentro de un handler de
eventos — y el `EventBus` de Nest no traga los rechazos de sus handlers, así que terminaba el proceso.
Se corrigió y quedó fijado con tests de regresión.

**El orden intuitivo de los decorators de resiliencia era el equivocado.** Con `breaker(retry(...))`
las 24 llamadas de un fan-out atraviesan el chequeo del circuito simultáneamente, todas con el
circuito cerrado, y el corte no sirve de nada: 48 s por búsqueda con el upstream caído. Sólo se vio
midiendo con el mock apagado; ningún test unitario lo habría mostrado, porque cada pieza por
separado funcionaba perfecto.

Los cuatro refuerzan la misma idea: **probar el sistema entero encuentra cosas que ninguna suite
unitaria puede encontrar.**

---

## 7. Resultado

|                                 | Antes     | Después  |
| ------------------------------- | --------- | -------- |
| `/search` en frío               | 18 113 ms | 5 023 ms |
| `/search` en caliente           | —         | ~6 ms    |
| Requests al upstream (caliente) | 24        | 0        |
| `/search` con el upstream caído | 500       | 200, con datos cacheados |
| Tests                           | 1         | 148      |

Las seis fases del plan quedaron implementadas. Los huecos conocidos que cada una dejó están
documentados en el README con su justificación y su punto de inserción, que era el otro objetivo del
proceso: que lo no hecho sea **una decisión explicada**, no un olvido.

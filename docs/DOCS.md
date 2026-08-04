# ATC Backend Challenge — Registro de cambios

## [4] TTL en caché — Evicción lazy por tipo de recurso

### Problema

`InMemoryCacheClient` no tenía soporte de expiración. Las entradas de caché vivían indefinidamente hasta el próximo restart del proceso. Esto generaba dos riesgos:

- **Memoria acumulada**: entradas `slots:` para fechas pasadas nunca se limpiaban. El README establece que solo se reciben consultas para los próximos 7 días, por lo que slots de días anteriores son puro desperdicio.
- **Datos stale sin red de seguridad**: si un evento de invalidación se perdía (network issue, restart parcial), la entrada incorrecta quedaba en caché para siempre.

La invalidación orientada a eventos (punto [2]) es el mecanismo primario; el TTL es la red de seguridad.

### Solución

TTL opcional en el puerto `CacheClient` con evicción **lazy**: se detecta la expiración en el momento del `get()`, sin ningún background timer.

### Arquitectura

**Puerto** (`cache.client.ts`)

```typescript
set<T>(key: string, value: T, ttlMs?: number): Promise<void>
```

El parámetro es opcional: sin `ttlMs` el comportamiento es idéntico al anterior (sin expiración). La política de cuánto dura cada tipo de clave vive en el dominio (handler), no en la infraestructura.

**Implementación** (`in-memory-cache.client.ts`)

```typescript
interface CacheEntry<T> {
  value: T;
  expiresAt: number | null; // null = sin expiración
}
```

Lógica de `get()`:
```
1. Si la entrada no existe → null
2. Si expiresAt !== null && Date.now() > expiresAt → delete + return null  (lazy cleanup)
3. Retornar value
```

Lógica de `set()`:
```
expiresAt = ttlMs != null ? Date.now() + ttlMs : null
```

**Handler** (`get-availability.handler.ts`)

```typescript
const TTL_1H_MS  = 60 * 60 * 1000;       // 1 hora
const TTL_24H_MS = 24 * 60 * 60 * 1000;  // 24 horas
```

| Key | TTL | Razón |
|---|---|---|
| `clubs:` | 1h | Seguridad ante eventos perdidos; event-invalidation es primario |
| `club-place:` | 1h | Reverse index; consistente con clubs |
| `courts:` | 1h | Ídem |
| `slots:` | 24h | Date-bound; event-invalidation es primario |

### Decisiones de diseño

**¿Por qué lazy y no eager?**
Eager requiere un `setInterval` + cleanup en `onModuleDestroy`. Para el volumen de este challenge (decenas de claves, no millones) la evicción lazy es correcta, simple y sin side effects. El `get()` ya recorre la entrada individualmente; el chequeo de expiración es O(1).

**¿Por qué el TTL en el puerto y no hardcodeado en la impl?**
Arquitectura hexagonal: la *política* (cuánto dura cada tipo de recurso) es lógica de negocio y pertenece al dominio. El puerto expone la capacidad; la implementación la honra. Si mañana se reemplaza `InMemoryCacheClient` por Redis, el handler no cambia.

**¿Por qué `null` y no `Infinity` o `0` para "sin expiración"?**
`null` es semánticamente correcto: la ausencia de un deadline no es un deadline en el infinito. Evita comparaciones flotantes y es explícito en el type.

### Archivos modificados
- `src/domain/ports/cache.client.ts` — firma de `set()` actualizada
- `src/infrastructure/cache/in-memory-cache.client.ts` — estructura `CacheEntry` + lazy eviction
- `src/domain/handlers/get-availability.handler.ts` — constantes TTL + TTL en cada `cache.set()`
- `src/domain/handlers/get-availability.handler.spec.ts` — 3 tests nuevos

### Tests agregados
- `returns null for expired cache entry` — AC2: entry con TTL=1ms expira correctamente
- `caches clubs with 1h TTL and slots with 24h TTL` — AC5: handler pasa TTLs correctos por tipo
- `re-fetches slots from API when cache entry has expired` — AC6: slot expirado → re-fetch real del API

**Resultado: 17/17 tests pasando.**

---

## [3] Paralelización y resiliencia del handler de disponibilidad

### Problema

`GetAvailabilityHandler.execute()` realizaba llamadas HTTP de forma **secuencial** aunque no existía ninguna dependencia entre ellas:

- `getCourts(clubId)` por cada club: N llamadas en fila
- `getAvailableSlots(clubId, courtId, date)` por cada cancha: N×M llamadas en fila

Con 5 clubes × 3 canchas → **16 llamadas HTTP en secuencia**. La latencia total era la suma de todas las latencias individuales.

Además, el handler **no tenía manejo de errores**. Si la API mock estaba caída, cualquier cache miss lanzaba una excepción no capturada → respuesta 500. El README establece explícitamente: *"Es preferible devolver resultados desactualizados que no devolver nada"*.

### Solución

Dos mejoras ortogonales aplicadas exclusivamente en `GetAvailabilityHandler`:

**1. Paralelización con `Promise.all`**

Se reemplazaron los loops `for...of` secuenciales por `Promise.all` en dos niveles:
- Todos los `getCourts` de los clubes se disparan en paralelo
- Todos los `getAvailableSlots` de las canchas de un club se disparan en paralelo

Con cache caliente no hay efecto (0 llamadas HTTP igual). El beneficio se nota en cold start.

**2. Resiliencia con `try/catch` por recurso**

Cada llamada al cliente HTTP fue encapsulada en su propio método privado con `try/catch`:

| Método | En caso de error | Efecto en la respuesta |
|---|---|---|
| `getClubs` | Devuelve `[]` | Respuesta vacía |
| `getCourts` | Devuelve `null` | El club es excluido de la respuesta |
| `getSlots` | Devuelve `[]` | La cancha aparece con `available: []` |

Todos los errores se loguean con `Logger.warn` de NestJS.

### Arquitectura

El handler se refactorizó en 4 métodos privados:

```
execute()
 ├── getClubs(placeId)                   → Club[] | []        (error → [])
 └── Promise.all(clubs.map(
       getClubWithAvailability()
        ├── getCourts(clubId)             → Court[] | null     (error → null → club excluido)
        └── Promise.all(courts.map(
              getSlots(clubId, courtId)   → Slot[]             (error → [])
            ))
     ))
```

### Decisiones de diseño

**¿Por qué `null` en `getCourts` y `[]` en `getSlots`?**
Son señales distintas: `null` en courts significa "no tenemos info de este club, excluirlo". `[]` en slots significa "la cancha existe pero no pudimos obtener disponibilidad" — la cancha sigue siendo válida.

**¿Por qué `Logger` como propiedad de clase y no inyectado?**
Es el patrón estándar de NestJS para loggers internos. No requiere cambios en el módulo ni en los tests de integración. Se mockea con `jest.spyOn(Logger.prototype, 'warn')` en unit tests.

**¿Por qué solo `GetAvailabilityHandler`?**
Los event handlers (club-updated, court-updated, slot-booked, slot-cancelled) no realizan llamadas HTTP — solo invalidan caché. No tienen problema de latencia ni de resiliencia en este momento.

### Archivos modificados
- `src/domain/handlers/get-availability.handler.ts` — refactorizado
- `src/domain/handlers/get-availability.handler.spec.ts` — extendido con nuevos tests

### Tests agregados
- `dispatches getCourts and getAvailableSlots in parallel for multiple clubs` — AC2 + AC3
- `returns [] and logs warn when getClubs throws` — AC4
- `excludes club and logs warn when getCourts throws` — AC5
- `returns available:[] and logs warn when getAvailableSlots throws` — AC6

**Resultado: 14/14 tests pasando.**

---

## [2] Capa de caché — Invalidación orientada a eventos

### Problema
`GetAvailabilityHandler.execute()` realizaba llamadas HTTP N+1 en cada request:
- 1× `getClubs(placeId)`
- N× `getCourts(clubId)` — una por club
- N×M× `getAvailableSlots(clubId, courtId, date)` — una por cancha

Para un lugar con 5 clubes × 3 canchas = **16 llamadas HTTP por consulta**.

### Solución
Patrón cache-aside con un puerto `CacheClient` (arquitectura hexagonal) respaldado por una implementación in-memory usando `Map`.
Los event handlers (que ya existían como stubs vacíos) ahora invalidan las claves de caché correspondientes cuando llegan eventos.

### Arquitectura

```
Domain
  ports/cache.client.ts                      ← nuevo puerto: interfaz CacheClient + token CACHE_CLIENT
  handlers/get-availability.handler.ts       ← modificado: cache-aside en getClubs, getCourts, getAvailableSlots
  handlers/club-updated.handler.ts           ← modificado: invalida clubes + slots (si cambió openhours)
  handlers/court-updated.handler.ts          ← modificado: invalida canchas
  handlers/slot-booked.handler.ts            ← nuevo: invalida slots en booking_created
  handlers/slot-cancelled.handler.ts         ← nuevo: invalida slots en booking_cancelled

Infrastructure
  cache/in-memory-cache.client.ts            ← nuevo: adaptador basado en Map

app.module.ts                                ← registra CACHE_CLIENT + nuevos handlers
```

### Esquema de claves de caché

| Dato | Clave | Invalidado por |
|---|---|---|
| Clubes por placeId | `clubs:{placeId}` | `club_updated` |
| Índice inverso | `club-place:{clubId}` | nunca (escritura única) |
| Canchas por club | `courts:{clubId}` | `court_updated` |
| Slots por cancha + fecha | `slots:{clubId}:{courtId}:{date}` | `booking_created`, `booking_cancelled` |
| Slots por club (prefijo) | `slots:{clubId}:` | `club_updated` con campo `openhours` |

### Decisiones de diseño

**¿Por qué un puerto `CacheClient`?**
El dominio no sabe que existe Redis. Reemplazar la implementación in-memory por Redis significa cambiar una línea en `app.module.ts` — sin tocar el dominio.

**¿Por qué un índice inverso `club-place:{clubId}`?**
Los eventos `club_updated` llegan con `clubId`, pero el caché está keyed por `placeId`. El índice inverso se escribe al momento de cachear y se resuelve al invalidar.

**¿Por qué `deleteByPrefix`?**
Cuando cambia `openhours`, todos los slots de ese club (todas las canchas, todas las fechas) quedan desactualizados. Un borrado por prefijo lo resuelve en O(n) sin necesidad de rastrear claves individuales por club.

**¿Por qué in-memory y no Redis?**
La abstracción del puerto hace que sea un swap de un solo archivo. In-memory funciona ahora; Redis es un drop-in cuando se necesite distribución.

### Archivos modificados
- `src/domain/ports/cache.client.ts` — nuevo
- `src/infrastructure/cache/in-memory-cache.client.ts` — nuevo
- `src/domain/handlers/get-availability.handler.ts` — modificado
- `src/domain/handlers/club-updated.handler.ts` — modificado
- `src/domain/handlers/court-updated.handler.ts` — modificado
- `src/domain/handlers/slot-booked.handler.ts` — nuevo
- `src/domain/handlers/slot-cancelled.handler.ts` — nuevo
- `src/app.module.ts` — modificado

### Tests agregados
- `get-availability.handler.spec.ts` — escenarios cache hit / cache miss
- `club-updated.handler.spec.ts` — invalidación con y sin `openhours`
- `court-updated.handler.spec.ts` — invalidación del caché de canchas
- `slot-booked.handler.spec.ts` — invalidación de clave de slot por fecha
- `slot-cancelled.handler.spec.ts` — invalidación de clave de slot por fecha

**Resultado: 10/10 tests pasando.**

---

## [1] Modelos de dominio completos — interfaces Club y Court

### Problema
`src/domain/model/club.ts` y `src/domain/model/court.ts` tenían placeholders `// TODO: fill`.
Esto bloqueaba la capa de caché (punto 2) porque el caché necesita conocer la forma completa de los datos,
especialmente `openhours` en `Club`, que es clave para la lógica de invalidación.

### Solución
Se reescribieron ambas interfaces para que coincidan con la forma completa que retorna la API mock de ATC.

### Interfaz Club

```typescript
// Interfaces anidadas agregadas
Country, Zone, Location, ClubProps, OpenHour

// Campos de Club agregados
permalink, logo, logo_url, background, background_url,
location, zone, props, attributes, openhours, _priority
```

### Interfaz Court

```typescript
// Interfaces anidadas agregadas
CourtAttributes, SportPivot, Sport

// Campos de Court agregados
attributes (CourtAttributes), sports (Sport[])
```

### Archivos modificados
- `src/domain/model/club.ts` — reescrito
- `src/domain/model/court.ts` — reescrito
- `src/domain/handlers/get-availability.handler.spec.ts` — actualizado con datos de mock completos

### Tests
**Resultado: 1/1 tests pasando.**

# ATC Backend Challenge — Registro de cambios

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

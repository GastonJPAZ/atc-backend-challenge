import { execFileSync, ExecFileSyncOptions } from 'child_process';
import * as http from 'http';
import * as net from 'net';
import * as path from 'path';
import { setTimeout as sleep } from 'timers/promises';

// Agregado por Iván Bazán: globalSetup de los e2e — reinicia el mock y espera a que esté listo
// antes de la primera suite. Automatiza el protocolo de gate que hasta ahora era manual, y que
// es obligatorio por dos bugs del mock (ambos verificados en vivo, ninguno es del código propio):
//
//   Bug A — `/test` (mock/data/index.js:46-53) hace `{...slot}` sin limpiar la clave `booked`,
//   mientras `/slots` (index.js:100-104) sí la limpia. En cuanto un `booking_cancelled` pone
//   `slot.booked = false`, el oráculo emite `"booked": false` de forma permanente y `/search`
//   nunca puede reproducirlo. El e2e provisto SÓLO pasa contra un mock recién reiniciado.
//
//   Bug B — `mock/server.js:16-29` incrementa `request_count` para toda request, pero sólo agenda
//   el decremento a los 60s en el camino aceptado: el 429 retorna antes (línea 21). Cada request
//   rechazada quema presupuesto para siempre. Una corrida que se pasa del límite deja el mock
//   degradado para la siguiente, y el rojo se vuelve crónico hasta que alguien lo reinicie.
//
// Sin esto, `yarn test:e2e` a secas —el comando natural para un revisor— da rojo por causas
// ajenas al código y, peor, deja el mock peor de lo que lo encontró.
//
// Nota sobre `maxWorkers: 1` en jest-e2e.json (va acá porque JSON no admite comentarios):
// Jest paraleliza las suites por defecto, y las tres juntas serían una ráfaga simultánea contra
// un límite de 60 req/min. Presupuesto medido de una corrida completa:
//
//   app.e2e-spec          24 (búsqueda en frío) + 1 (oráculo /test)  = 25
//   availability.e2e-spec 24 (búsqueda en frío) + 1 (oráculo /test)  = 25
//   atc-client.e2e-spec   2 × 404 + 1 × getClubs + 1 × timeout       =  4
//   readiness de este setup (una sola request a /zones)              =  1
//                                                                     ----
//                                                                      55 / 60
//
// Desde la Fase 2 la corrida completa dura ~17s (antes ~43s), así que las 55 requests entran
// enteras en una sola ventana de 60s: ningún token alcanza a volver y el pico real ES 55. El
// margen es de 5 requests, y por el Bug B gastarlo no cuesta un reintento sino presupuesto
// permanente del mock.
//
// Nota sobre `forceExit: true` en jest-e2e.json (mismo motivo: JSON no admite comentarios):
// El spec provisto `app.e2e-spec.ts` crea una app de Nest y **nunca la cierra** — no tiene `afterAll`.
// Antes de la Fase 3 eso era inofensivo, pero desde que la app sostiene una conexión a Redis, ese
// socket queda vivo y el worker de Jest no termina: los tests pasan, se imprime el resumen, y el
// proceso se queda colgado indefinidamente. Como ese spec se entrega intacto a propósito, no se lo
// puede arreglar desde adentro, y `forceExit` es el mecanismo que Jest provee justamente para esto.
//
// El resto de las suites SÍ liberan lo suyo (`app.close()`, `store.onModuleDestroy()`), así que
// esto no está tapando fugas propias. Para verificarlo: `jest --config ./test/jest-e2e.json
// --detectOpenHandles` corre in-band y no reporta ningún handle.
//
// `maxWorkers: 1` no cambia ese total —entra en la misma ventana con 1 worker o con 3— pero sí
// acota la concurrencia instantánea: en paralelo habría 3 búsquedas × 8 requests en vuelo = 24
// sockets simultáneos contra el mock, y un fallo parcial se entremezclaría entre suites en vez de
// ser atribuible a una. Serializar mantiene el perfil de carga igual al de una búsqueda real.

const MOCK_HOST = '127.0.0.1';
const MOCK_PORT = 4000;
const REDIS_PORT = 6379;

// Agregado por Iván Bazán: desde la Fase 3 se recrean AMBOS servicios, y el caché es la razón.
// Recrear el mock le devuelve sus datos originales, pero Redis sobreviviría con el caché
// construido contra la instancia anterior: la corrida siguiente serviría slots de un mock que ya
// no existe y los compararía contra un oráculo fresco. Rojo garantizado, y con toda la pinta de
// una regresión del código.
//
// Se recrea el contenedor en vez de hacer FLUSHALL porque Redis corre sin persistencia
// (`--save "" --appendonly no`): recrearlo YA deja el caché vacío, no hace falta un comando
// aparte, y de paso garantiza que el servicio esté levantado.
const COMPOSE_SERVICES = ['mock', 'redis'];
const PROJECT_ROOT = path.resolve(__dirname, '..');

const READY_TIMEOUT_MS = 60_000;
const TCP_POLL_INTERVAL_MS = 250;
const HTTP_RETRY_INTERVAL_MS = 500;

// Agregado por Iván Bazán: los gates de correctitud necesitan el emisor de eventos prácticamente
// apagado. Con el default de 10s, entre 1 y 2 `booking_*` caen dentro de los ~18s que tarda una
// búsqueda en frío: `/search` compone su respuesta leyendo cancha por cancha mientras el mock muta
// por debajo, y el oráculo `/test` —que se consulta después— ya ve otro estado. El rojo resultante
// es timing, no un bug del código, y es el tercer síntoma de la tabla de diagnóstico del roadmap.
// Se deja overridable para el estrés de la Fase 6, que necesita justo lo contrario.
const GATE_EVENT_INTERVAL_SECONDS = process.env.EVENT_INTERVAL_SECONDS ?? '600';

export default async function globalSetup(): Promise<void> {
  const restarted = restartMock();
  await waitUntilReady(restarted);
  await waitForPort(REDIS_PORT, restarted);
}

// Agregado por Iván Bazán: se usa `up -d --force-recreate` y no `restart` porque `restart` reusa
// el contenedor existente y NO vuelve a leer el entorno: con él, EVENT_INTERVAL_SECONDS quedaría
// pegado al valor con el que se creó. Recrear también da estado de datos limpio (Bug A) y
// `request_count` en cero (Bug B), que es exactamente lo que el gate necesita.
//
// Es best-effort a propósito. Si no hay docker CLI en el host (CI con el mock levantado de otra
// forma, o un revisor sin Docker Desktop), degradar a `warn` y seguir es mejor que tumbar la
// corrida: los tests todavía pueden pasar contra un mock que ya esté fresco. Lo que NO se tolera
// es que el mock no responda (ver waitUntilReady).
function restartMock(): boolean {
  try {
    execFileSync(
      'docker',
      ['compose', 'up', '-d', '--force-recreate', ...COMPOSE_SERVICES],
      {
        cwd: PROJECT_ROOT,
        stdio: 'pipe',
        timeout: 120_000,
        env: {
          ...process.env,
          EVENT_INTERVAL_SECONDS: GATE_EVENT_INTERVAL_SECONDS,
        },
      } as ExecFileSyncOptions,
    );
    console.log(
      `[e2e] recreados: ${COMPOSE_SERVICES.join(', ')} — ` +
        `EVENT_INTERVAL_SECONDS=${GATE_EVENT_INTERVAL_SECONDS}, caché vacío`,
    );
    return true;
  } catch (error) {
    console.warn(
      `[e2e] WARN: no se pudieron recrear los servicios (${messageOf(
        error,
      )}). ` +
        'Se continúa, pero por el Bug A el e2e provisto puede dar rojo si el mock ' +
        'acumula uptime, los eventos pueden mutar los datos durante la búsqueda, y un ' +
        'caché con datos de una instancia previa del mock no va a coincidir con el oráculo. ' +
        'A mano: EVENT_INTERVAL_SECONDS=600 docker compose up -d --force-recreate mock redis',
    );
    return false;
  }
}

// Agregado por Iván Bazán: readiness en dos etapas, ordenadas por costo.
//
// Etapa 1 — TCP: abrir y cerrar un socket no atraviesa el ruteo de fastify, así que NO pasa por
// el hook `onRequest` y cuesta CERO tokens del presupuesto de 60/min. Es la sonda con la que se
// puede hacer polling agresivo sin consecuencias.
//
// Etapa 2 — HTTP a `/zones`: el TCP solo no alcanza, porque el proxy de puertos de Docker puede
// aceptar la conexión antes de que el proceso node adentro del contenedor esté escuchando (falso
// positivo). Una request real es la única confirmación definitiva. Se usa `/zones`
// (mock/server.js:31-33) porque es el ÚNICO endpoint sin `await setTimeout` cableado: los demás
// tienen 3s (/clubs), 1s (/courts) o 0.5s (/slots). Cuesta exactamente 1 token, y por eso se hace
// una sola vez y recién cuando el TCP ya dio verde — no en un loop.
async function waitUntilReady(restarted: boolean): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (await tcpIsOpen(MOCK_PORT)) {
      if (await httpIsServing()) {
        console.log(`[e2e] mock listo en ${MOCK_HOST}:${MOCK_PORT}`);
        return;
      }
      // El puerto está abierto pero fastify todavía no sirve: reintentar con más aire para no
      // quemar tokens de a uno mientras el contenedor termina de arrancar.
      await sleep(HTTP_RETRY_INTERVAL_MS);
      continue;
    }
    await sleep(TCP_POLL_INTERVAL_MS);
  }

  // Agregado por Iván Bazán: acá sí se corta la corrida. Si el mock no responde, las tres suites
  // van a fallar igual, pero con timeouts opacos; un error accionable ahora ahorra el debug.
  throw new Error(
    `[e2e] el mock no respondió en ${MOCK_HOST}:${MOCK_PORT} tras ` +
      `${READY_TIMEOUT_MS / 1000}s` +
      (restarted ? ' del reinicio' : ' (no se pudo reiniciar)') +
      '. Levantalo con: docker compose up -d mock',
  );
}

// Agregado por Iván Bazán: espera a que un puerto acepte conexiones. Para Redis alcanza con esto
// —no hay presupuesto de requests que cuidar ni endpoint barato que elegir— y además un Redis que
// todavía no responde degrada solo: el decorator trata el error como miss y la búsqueda sigue
// contra el upstream. Por eso acá no se corta la corrida, sólo se avisa.
async function waitForPort(port: number, recreated: boolean): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (await tcpIsOpen(port)) {
      console.log(`[e2e] redis listo en ${MOCK_HOST}:${port}`);
      return;
    }
    await sleep(TCP_POLL_INTERVAL_MS);
  }

  console.warn(
    `[e2e] WARN: redis no aceptó conexiones en ${MOCK_HOST}:${port}` +
      (recreated ? '' : ' (no se pudo recrear)') +
      '. La API degrada a "sin caché", así que los tests de correctitud igual deberían pasar; ' +
      'los de caché van a fallar.',
  );
}

// Agregado por Iván Bazán: sonda TCP sin costo de presupuesto (no llega al hook onRequest)
function tcpIsOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: MOCK_HOST, port });
    const settle = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(1_000);
    socket.once('connect', () => settle(true));
    socket.once('timeout', () => settle(false));
    socket.once('error', () => settle(false));
  });
}

// Agregado por Iván Bazán: confirmación definitiva contra /zones — 1 sola request, 1 solo token
function httpIsServing(): Promise<boolean> {
  return new Promise((resolve) => {
    const request = http.get(
      { host: MOCK_HOST, port: MOCK_PORT, path: '/zones', timeout: 5_000 },
      (response) => {
        // Se drena el body: dejarlo sin consumir mantiene el socket vivo y Jest reporta
        // handles abiertos al terminar el setup.
        response.resume();
        resolve(response.statusCode === 200);
      },
    );
    request.once('timeout', () => {
      request.destroy();
      resolve(false);
    });
    request.once('error', () => resolve(false));
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

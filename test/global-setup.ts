import { execFileSync, ExecFileSyncOptions } from 'child_process';
import * as http from 'http';
import * as net from 'net';
import * as path from 'path';
import { setTimeout as sleep } from 'timers/promises';

// Agregado por Iván Bazán: recrea mock y redis antes de la primera suite. Es obligatorio por dos
// bugs del mock, ambos verificados en vivo:
//
//   Bug A — `/test` (mock/data/index.js:46-53) no limpia la clave `booked` y `/slots` sí. Tras el
//   primer `booking_cancelled` el oráculo emite `"booked": false` para siempre, algo que `/search`
//   no puede reproducir: el e2e provisto sólo pasa contra un mock recién reiniciado.
//
//   Bug B — `mock/server.js:16-29` incrementa `request_count` siempre, pero sólo agenda el
//   decremento en el camino aceptado. Cada 429 quema presupuesto de forma permanente.
//
// Notas sobre jest-e2e.json (van acá porque JSON no admite comentarios): `maxWorkers: 1` serializa
// las suites, que juntas consumen 55 de los 60 req/min disponibles; `forceExit: true` es necesario
// porque el spec provisto crea una app de Nest y nunca la cierra, y esa app sostiene una conexión
// a Redis que impide terminar al worker. Las demás suites sí liberan sus recursos.

const MOCK_HOST = '127.0.0.1';
const MOCK_PORT = 4000;
const REDIS_PORT = 6379;

// Agregado por Iván Bazán: se recrean AMBOS servicios. Recrear sólo el mock dejaría a Redis con el
// caché construido contra la instancia anterior, y la corrida siguiente compararía slots viejos
// contra un oráculo fresco. Como Redis corre sin persistencia, recrearlo ya lo deja vacío.
const COMPOSE_SERVICES = ['mock', 'redis'];
const PROJECT_ROOT = path.resolve(__dirname, '..');

const READY_TIMEOUT_MS = 60_000;
const TCP_POLL_INTERVAL_MS = 250;
const HTTP_RETRY_INTERVAL_MS = 500;

// Agregado por Iván Bazán: con el default de 10s, uno o dos `booking_*` caen DENTRO de la búsqueda
// y el mock muta mientras `/search` compone su respuesta: el oráculo, consultado después, ya ve
// otro estado. El rojo sería de timing, no del código.
const GATE_EVENT_INTERVAL_SECONDS = process.env.EVENT_INTERVAL_SECONDS ?? '600';

export default async function globalSetup(): Promise<void> {
  const restarted = restartMock();
  await waitUntilReady(restarted);
  await waitForPort(REDIS_PORT, restarted);
}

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

// Agregado por Iván Bazán: readiness en dos etapas, ordenadas por costo. El TCP no atraviesa el
async function waitUntilReady(restarted: boolean): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (await tcpIsOpen(MOCK_PORT)) {
      if (await httpIsServing()) {
        console.log(`[e2e] mock listo en ${MOCK_HOST}:${MOCK_PORT}`);
        return;
      }
      await sleep(HTTP_RETRY_INTERVAL_MS);
      continue;
    }
    await sleep(TCP_POLL_INTERVAL_MS);
  }

  throw new Error(
    `[e2e] el mock no respondió en ${MOCK_HOST}:${MOCK_PORT} tras ` +
      `${READY_TIMEOUT_MS / 1000}s` +
      (restarted ? ' del reinicio' : ' (no se pudo reiniciar)') +
      '. Levantalo con: docker compose up -d mock',
  );
}

// Agregado por Iván Bazán: para Redis alcanza el TCP, y su ausencia no corta la corrida — el
// decorator trata un caché caído como miss y la búsqueda sigue contra el upstream.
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

function httpIsServing(): Promise<boolean> {
  return new Promise((resolve) => {
    const request = http.get(
      { host: MOCK_HOST, port: MOCK_PORT, path: '/zones', timeout: 5_000 },
      (response) => {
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

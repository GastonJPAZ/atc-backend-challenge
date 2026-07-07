import http from 'k6/http';
import { check, sleep } from 'k6';
import {
  PLACE_IDS,
  randomItem,
  randomDateWithinNext7Days,
  randomEvent,
} from './lib/data.js';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

const SOAK_DURATION = __ENV.SOAK_DURATION || '10m';
const RESILIENCE_DURATION = __ENV.RESILIENCE_DURATION || '3m';

// Definición de cada escenario + una duración aproximada (en segundos), usada
// solo para calcular el `startTime` cuando se corren varios en secuencia.
const SCENARIO_DEFINITIONS = {
  smoke: {
    durationSeconds: 20,
    config: {
      executor: 'constant-vus',
      vus: 2,
      duration: '20s',
      exec: 'searchScenario',
    },
  },
  average_load: {
    durationSeconds: 180,
    config: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 10 },
        { duration: '2m', target: 10 },
        { duration: '30s', target: 0 },
      ],
      exec: 'searchScenario',
    },
  },
  spike: {
    durationSeconds: 60,
    config: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '10s', target: 5 },
        { duration: '10s', target: 80 },
        { duration: '20s', target: 80 },
        { duration: '10s', target: 5 },
        { duration: '10s', target: 0 },
      ],
      exec: 'searchScenario',
    },
  },
  events_webhook: {
    durationSeconds: 60,
    config: {
      executor: 'constant-arrival-rate',
      rate: 20,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 20,
      maxVUs: 50,
      exec: 'eventsScenario',
    },
  },
  mixed_realistic: {
    durationSeconds: 180,
    config: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 20 },
        { duration: '2m', target: 20 },
        { duration: '30s', target: 0 },
      ],
      exec: 'mixedScenario',
    },
  },
  stress: {
    durationSeconds: 240,
    config: {
      executor: 'ramping-arrival-rate',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 300,
      stages: [
        { duration: '1m', target: 20 },
        { duration: '1m', target: 60 },
        { duration: '1m', target: 120 },
        { duration: '1m', target: 0 },
      ],
      exec: 'searchScenario',
    },
  },
  soak: {
    durationSeconds: parseDurationSeconds(SOAK_DURATION),
    config: {
      executor: 'constant-vus',
      vus: 15,
      duration: SOAK_DURATION,
      exec: 'searchScenario',
    },
  },
  resilience: {
    durationSeconds: parseDurationSeconds(RESILIENCE_DURATION),
    config: {
      executor: 'constant-vus',
      vus: 5,
      duration: RESILIENCE_DURATION,
      exec: 'searchScenario',
    },
  },
};

const DEFAULT_BUNDLE = [
  'smoke',
  'average_load',
  'spike',
  'events_webhook',
  'mixed_realistic',
];
const HEAVY_ONLY = ['stress', 'soak', 'resilience'];

function parseDurationSeconds(duration) {
  const match = /^(\d+)(s|m|h)$/.exec(duration);
  if (!match) {
    return 600;
  }
  const value = parseInt(match[1], 10);
  const unit = { s: 1, m: 60, h: 3600 }[match[2]];
  return value * unit;
}

function selectScenarioNames() {
  const requested = __ENV.SCENARIO || 'default';
  if (requested === 'default') {
    return DEFAULT_BUNDLE;
  }
  if (requested === 'all') {
    return DEFAULT_BUNDLE.concat(HEAVY_ONLY);
  }
  if (SCENARIO_DEFINITIONS[requested]) {
    return [requested];
  }
  throw new Error(
    `SCENARIO desconocido: "${requested}". Válidos: default, all, ${Object.keys(
      SCENARIO_DEFINITIONS,
    ).join(', ')}`,
  );
}

function buildScenarios(names) {
  const scenarios = {};
  let cursor = 0;
  for (const name of names) {
    const { config, durationSeconds } = SCENARIO_DEFINITIONS[name];
    scenarios[name] = Object.assign({}, config, { startTime: `${cursor}s` });
    cursor += durationSeconds + 5; // pequeño margen entre escenarios
  }
  return scenarios;
}

export const options = {
  scenarios: buildScenarios(selectScenarioNames()),
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{scenario:smoke}': ['p(95)<1000'],
    'http_req_duration{scenario:average_load}': ['p(95)<800'],
    'http_req_duration{scenario:spike}': ['p(95)<2000'],
    'http_req_duration{scenario:events_webhook}': ['p(95)<300'],
    'http_req_duration{scenario:mixed_realistic}': ['p(95)<1500'],    
    'http_req_duration{scenario:stress}': ['p(95)<5000'],
  },
};

export function setup() {
  const placeId = randomItem(PLACE_IDS);
  const res = http.get(
    `${BASE_URL}/search?placeId=${placeId}&date=${randomDateWithinNext7Days()}`,
  );
  if (res.status !== 200) {
    throw new Error(
      `Sanity check falló: GET /search devolvió ${res.status}. ¿Está la API arriba en ${BASE_URL}?`,
    );
  }
}

export function searchScenario() {
  const placeId = randomItem(PLACE_IDS);
  const date = randomDateWithinNext7Days();
  const res = http.get(`${BASE_URL}/search?placeId=${placeId}&date=${date}`, {
    tags: { name: 'search' },
  });

  check(res, {
    'search: status is 200': (r) => r.status === 200,
    'search: body is an array': (r) => {
      try {
        return Array.isArray(JSON.parse(r.body));
      } catch (e) {
        return false;
      }
    },
  });

  sleep(randomBetween(0.2, 1));
}

export function eventsScenario() {
  const res = http.post(`${BASE_URL}/events`, JSON.stringify(randomEvent()), {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'events' },
  });

  check(res, { 'events: status is 201': (r) => r.status === 201 });

  sleep(randomBetween(0.1, 0.5));
}

export function mixedScenario() {  
  if (Math.random() < 0.85) {
    searchScenario();
  } else {
    eventsScenario();
  }
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

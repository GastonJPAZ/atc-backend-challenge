import { Controller, Get, Header } from '@nestjs/common';

@Controller('dashboard')
export class DashboardController {
  @Get()
  @Header('Content-Type', 'text/html')
  getDashboard(): string {
    return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ATC API Metrics</title>
  <style>
    :root {
      color-scheme: dark;
      --background: #080d18;
      --surface: #111827;
      --surface-raised: #172033;
      --border: #263249;
      --text: #edf2f7;
      --muted: #95a3b8;
      --blue: #5aa7ff;
      --green: #35d07f;
      --orange: #ffad42;
      --red: #ff5d6c;
      --purple: #a98bff;
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100vh;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at 10% 0%, rgba(90, 167, 255, 0.12), transparent 28rem),
        radial-gradient(circle at 90% 100%, rgba(169, 139, 255, 0.1), transparent 30rem),
        var(--background);
    }

    main {
      width: min(1180px, calc(100% - 32px));
      margin: 0 auto;
      padding: 42px 0 56px;
    }

    header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 24px;
      margin-bottom: 28px;
    }

    h1 { margin: 0 0 8px; font-size: clamp(1.8rem, 4vw, 2.7rem); letter-spacing: -0.04em; }
    h2 { margin: 0; font-size: 1rem; font-weight: 650; }
    p { margin: 0; color: var(--muted); }

    .status-line {
      display: flex;
      align-items: center;
      gap: 9px;
      color: var(--muted);
      font-size: 0.85rem;
      white-space: nowrap;
    }

    .live-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--green);
      box-shadow: 0 0 0 5px rgba(53, 208, 127, 0.12);
    }

    .live-dot.error {
      background: var(--red);
      box-shadow: 0 0 0 5px rgba(255, 93, 108, 0.12);
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
    }

    .card {
      min-width: 0;
      padding: 22px;
      border: 1px solid var(--border);
      border-radius: 16px;
      background: linear-gradient(145deg, rgba(23, 32, 51, 0.96), rgba(17, 24, 39, 0.96));
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.2);
    }

    .card-title {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 22px;
    }

    .eyebrow {
      color: var(--muted);
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }

    .metrics {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }

    .metric {
      padding: 14px;
      border: 1px solid rgba(149, 163, 184, 0.13);
      border-radius: 12px;
      background: rgba(8, 13, 24, 0.38);
    }

    .metric-label { color: var(--muted); font-size: 0.78rem; }
    .metric-value { margin-top: 5px; font-size: 1.55rem; font-weight: 720; letter-spacing: -0.03em; }
    .metric-value.small { font-size: 1rem; line-height: 1.55; overflow-wrap: anywhere; }

    .progress-block { margin-top: 18px; }
    .progress-label { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 8px; color: var(--muted); font-size: 0.8rem; }
    .progress {
      height: 10px;
      overflow: hidden;
      border-radius: 999px;
      background: #080d18;
      border: 1px solid rgba(149, 163, 184, 0.15);
    }
    .progress-fill {
      width: 0;
      height: 100%;
      border-radius: inherit;
      background: linear-gradient(90deg, var(--blue), var(--purple));
      transition: width 350ms ease;
    }
    .progress-fill.tokens { background: linear-gradient(90deg, var(--orange), var(--green)); }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 11px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 800;
      letter-spacing: 0.06em;
    }
    .badge::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
    .badge.closed { color: var(--green); background: rgba(53, 208, 127, 0.12); }
    .badge.open { color: var(--red); background: rgba(255, 93, 108, 0.12); }
    .badge.half-open { color: var(--orange); background: rgba(255, 173, 66, 0.12); }

    .error-message {
      display: none;
      margin-bottom: 18px;
      padding: 12px 14px;
      color: #ffd9dd;
      border: 1px solid rgba(255, 93, 108, 0.35);
      border-radius: 10px;
      background: rgba(255, 93, 108, 0.09);
    }
    .error-message.visible { display: block; }

    .activity { margin-top: 18px; }
    .activity-list { display: grid; gap: 8px; }
    .log-entry {
      display: grid;
      grid-template-columns: 74px minmax(120px, auto) 1fr;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border: 1px solid rgba(149, 163, 184, 0.12);
      border-radius: 10px;
      background: rgba(8, 13, 24, 0.38);
    }
    .log-time { color: var(--muted); font-size: 0.78rem; font-variant-numeric: tabular-nums; }
    .log-detail { min-width: 0; overflow-wrap: anywhere; color: #d8e0ec; font-size: 0.86rem; }
    .log-badge {
      width: fit-content;
      padding: 4px 8px;
      border-radius: 999px;
      font-size: 0.68rem;
      font-weight: 750;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .log-badge.cache-hit { color: var(--green); background: rgba(53, 208, 127, 0.12); }
    .log-badge.cache-miss { color: var(--orange); background: rgba(255, 173, 66, 0.12); }
    .log-badge.cache-stale { color: #ffe06a; background: rgba(255, 224, 106, 0.12); }
    .log-badge.rate-limit-consumed { color: var(--blue); background: rgba(90, 167, 255, 0.12); }
    .log-badge.rate-limit-wait { color: var(--red); background: rgba(255, 93, 108, 0.12); }
    .log-badge.circuit { color: var(--purple); background: rgba(169, 139, 255, 0.12); }
    .log-badge.dedup-saved { color: #69d8ef; background: rgba(105, 216, 239, 0.12); }
    .log-badge.event-received { color: #b1bccb; background: rgba(177, 188, 203, 0.12); }
    .empty-log { padding: 24px; text-align: center; color: var(--muted); }
    .activity-controls {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 14px;
    }
    .log-search {
      flex: 1;
      min-width: 0;
      padding: 10px 12px;
      color: #e8edf5;
      border: 1px solid rgba(149, 163, 184, 0.2);
      border-radius: 10px;
      outline: none;
      background: rgba(8, 13, 24, 0.48);
    }
    .log-search::placeholder { color: var(--muted); }
    .log-search:focus { border-color: rgba(90, 167, 255, 0.65); box-shadow: 0 0 0 3px rgba(90, 167, 255, 0.1); }
    .log-toggle {
      padding: 10px 14px;
      color: var(--blue);
      border: 1px solid rgba(90, 167, 255, 0.3);
      border-radius: 10px;
      background: rgba(90, 167, 255, 0.1);
      font-weight: 750;
      cursor: pointer;
      white-space: nowrap;
    }
    .log-toggle:hover { background: rgba(90, 167, 255, 0.16); }
    .log-toggle:disabled { opacity: 0.45; cursor: default; }
    .log-count { margin-bottom: 12px; color: var(--muted); font-size: 0.8rem; }

    .benchmark { margin-top: 18px; }
    .benchmark-heading { display: flex; align-items: center; gap: 10px; }
    .benchmark-icon {
      display: inline-grid;
      width: 30px;
      height: 30px;
      place-items: center;
      border-radius: 9px;
      color: var(--blue);
      background: rgba(90, 167, 255, 0.12);
    }
    .benchmark-table-wrap {
      overflow-x: auto;
      border: 1px solid rgba(149, 163, 184, 0.12);
      border-radius: 12px;
    }
    .benchmark-table { width: 100%; min-width: 760px; border-collapse: collapse; }
    .benchmark-table th,
    .benchmark-table td { padding: 14px 16px; text-align: left; border-bottom: 1px solid rgba(149, 163, 184, 0.1); }
    .benchmark-table th {
      color: var(--muted);
      background: rgba(8, 13, 24, 0.48);
      font-size: 0.72rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .benchmark-table td { color: #d8e0ec; font-size: 0.87rem; }
    .benchmark-table tbody tr:last-child td { border-bottom: 0; }
    .benchmark-table tbody tr:hover { background: rgba(90, 167, 255, 0.04); }
    .benchmark-table .without-optimization { color: #ff9da7; }
    .benchmark-table .with-optimization { color: #7de3aa; font-weight: 700; }
    .improvement-badge {
      display: inline-flex;
      padding: 5px 9px;
      border-radius: 999px;
      color: var(--green);
      background: rgba(53, 208, 127, 0.12);
      font-size: 0.75rem;
      font-weight: 800;
      white-space: nowrap;
    }
    .improvement-badge.blue { color: var(--blue); background: rgba(90, 167, 255, 0.12); }

    .system-explanation { margin-top: 18px; }
    .system-list { display: grid; gap: 10px; }
    .system-item {
      overflow: hidden;
      border: 1px solid rgba(149, 163, 184, 0.14);
      border-radius: 12px;
      background: rgba(8, 13, 24, 0.3);
      transition: border-color 180ms ease, background 180ms ease;
    }
    .system-item.open { border-color: rgba(90, 167, 255, 0.3); background: rgba(8, 13, 24, 0.48); }
    .system-trigger {
      display: grid;
      width: 100%;
      grid-template-columns: 42px minmax(0, 1fr) 24px;
      align-items: center;
      gap: 12px;
      padding: 16px;
      color: inherit;
      border: 0;
      background: transparent;
      text-align: left;
      cursor: pointer;
    }
    .system-trigger:focus-visible { outline: 2px solid var(--blue); outline-offset: -3px; }
    .system-icon {
      display: grid;
      width: 42px;
      height: 42px;
      place-items: center;
      border-radius: 11px;
      background: rgba(90, 167, 255, 0.1);
      font-size: 1.25rem;
    }
    .system-copy { min-width: 0; }
    .system-title { margin-bottom: 4px; color: #f4f7fb; font-size: 0.96rem; font-weight: 800; }
    .system-summary { color: var(--muted); font-size: 0.84rem; line-height: 1.5; }
    .system-chevron {
      color: var(--muted);
      font-size: 1.15rem;
      text-align: center;
      transition: transform 220ms ease, color 220ms ease;
    }
    .system-item.open .system-chevron { color: var(--blue); transform: rotate(180deg); }
    .system-detail {
      display: grid;
      grid-template-rows: 0fr;
      background: rgba(90, 167, 255, 0.035);
      transition: grid-template-rows 260ms ease;
    }
    .system-item.open .system-detail { grid-template-rows: 1fr; }
    .system-detail-inner { overflow: hidden; }
    .system-detail ul {
      margin: 0;
      padding: 15px 24px 18px 74px;
      color: #cdd6e3;
      border-top: 1px solid rgba(149, 163, 184, 0.1);
      font-size: 0.84rem;
      line-height: 1.6;
    }
    .system-detail li + li { margin-top: 6px; }
    .system-detail li::marker { color: var(--blue); }

    @media (max-width: 760px) {
      main { width: min(100% - 22px, 560px); padding-top: 26px; }
      header { align-items: flex-start; flex-direction: column; }
      .grid { grid-template-columns: 1fr; }
      .log-entry { grid-template-columns: 66px 1fr; }
      .log-detail { grid-column: 1 / -1; }
      .activity-controls { align-items: stretch; flex-direction: column; }
      .system-trigger { grid-template-columns: 38px minmax(0, 1fr) 20px; padding: 14px; }
      .system-icon { width: 38px; height: 38px; }
      .system-detail ul { padding: 14px 18px 16px 36px; }
    }

    @media (max-width: 420px) {
      .metrics { grid-template-columns: 1fr; }
      .card { padding: 18px; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <div class="eyebrow">Alquila Tu Cancha</div>
        <h1>API Metrics Dashboard</h1>
        <p>Estado operativo del caché y las protecciones del servicio.</p>
      </div>
      <div class="status-line">
        <span id="live-dot" class="live-dot"></span>
        <span id="updated-at">Esperando primera actualización…</span>
      </div>
    </header>

    <div id="error-message" class="error-message"></div>

    <section class="grid">
      <article class="card">
        <div class="card-title"><h2>Caché Redis</h2><span class="eyebrow">Performance</span></div>
        <div class="metrics">
          <div class="metric"><div class="metric-label">Hits</div><div id="cache-hits" class="metric-value">0</div></div>
          <div class="metric"><div class="metric-label">Misses</div><div id="cache-misses" class="metric-value">0</div></div>
          <div class="metric"><div class="metric-label">Stale servidos</div><div id="cache-stale" class="metric-value">0</div></div>
          <div class="metric"><div class="metric-label">Hit rate</div><div id="cache-rate" class="metric-value">0%</div></div>
        </div>
        <div class="progress-block">
          <div class="progress-label"><span>Eficiencia del caché</span><span id="cache-rate-label">0%</span></div>
          <div class="progress"><div id="cache-progress" class="progress-fill"></div></div>
        </div>
      </article>

      <article class="card">
        <div class="card-title"><h2>Rate limiter</h2><span class="eyebrow">55 req/min</span></div>
        <div class="metrics">
          <div class="metric"><div class="metric-label">Tokens disponibles</div><div id="rate-tokens" class="metric-value">55</div></div>
          <div class="metric"><div class="metric-label">Requests consumidas</div><div id="rate-consumed" class="metric-value">0</div></div>
        </div>
        <div class="progress-block">
          <div class="progress-label"><span>Capacidad disponible</span><span id="tokens-label">55 / 55</span></div>
          <div class="progress"><div id="tokens-progress" class="progress-fill tokens"></div></div>
        </div>
      </article>

      <article class="card">
        <div class="card-title"><h2>Circuit breaker</h2><span id="circuit-state" class="badge closed">CLOSED</span></div>
        <div class="metrics">
          <div class="metric"><div class="metric-label">Fallos consecutivos</div><div id="circuit-failures" class="metric-value">0</div></div>
          <div class="metric"><div class="metric-label">Tasa de éxito</div><div id="circuit-success" class="metric-value">100%</div></div>
          <div class="metric"><div class="metric-label">Requests evaluadas</div><div id="circuit-total" class="metric-value">0</div></div>
          <div class="metric"><div class="metric-label">Último fallo</div><div id="circuit-last" class="metric-value small">Nunca</div></div>
        </div>
      </article>

      <article class="card">
        <div class="card-title"><h2>Request deduplicator</h2><span class="eyebrow">Coalescing</span></div>
        <div class="metrics">
          <div class="metric"><div class="metric-label">Claves activas</div><div id="dedup-active" class="metric-value">0</div></div>
          <div class="metric"><div class="metric-label">Total deduplicadas</div><div id="dedup-total" class="metric-value">0</div></div>
        </div>
      </article>
    </section>

    <section class="benchmark card">
      <div class="card-title">
        <div class="benchmark-heading"><span class="benchmark-icon" aria-hidden="true">⚡</span><h2>Benchmark comparativo</h2></div>
        <span class="eyebrow">Resultados medidos</span>
      </div>
      <div class="benchmark-table-wrap">
        <table class="benchmark-table">
          <thead>
            <tr>
              <th>Escenario</th>
              <th>Sin optimización</th>
              <th>Con optimización</th>
              <th>Mejora</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Zona chica — caché frío</td>
              <td class="without-optimization">~9s secuencial</td>
              <td class="with-optimization">2.8s paralelo</td>
              <td><span class="improvement-badge">68% más rápido</span></td>
            </tr>
            <tr>
              <td>Zona chica — caché caliente</td>
              <td class="without-optimization">~9s</td>
              <td class="with-optimization">0.028s</td>
              <td><span class="improvement-badge">99.7% más rápido</span></td>
            </tr>
            <tr>
              <td>Zona grande — caché frío</td>
              <td class="without-optimization">timeout +60s</td>
              <td class="with-optimization">4.4s paralelo</td>
              <td><span class="improvement-badge blue">Sin timeout</span></td>
            </tr>
            <tr>
              <td>Zona grande — caché caliente</td>
              <td class="without-optimization">timeout +60s</td>
              <td class="with-optimization">0.036s</td>
              <td><span class="improvement-badge blue">Sin timeout</span></td>
            </tr>
            <tr>
              <td>10 requests simultáneas</td>
              <td class="without-optimization">10× llamadas al mock</td>
              <td class="with-optimization">1× llamada al mock</td>
              <td><span class="improvement-badge">90% menos llamadas</span></td>
            </tr>
            <tr>
              <td>Límite requests/min</td>
              <td class="without-optimization">2 búsquedas grandes</td>
              <td class="with-optimization">55 rpm controladas</td>
              <td><span class="improvement-badge blue">Sin 429</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="system-explanation card">
      <div class="card-title"><h2>Cómo funciona el sistema</h2><span class="eyebrow">Arquitectura y resiliencia</span></div>
      <div class="system-list">
        <article class="system-item">
          <button class="system-trigger" type="button" aria-expanded="false" aria-controls="system-cache-detail">
            <span class="system-icon" aria-hidden="true">🗄️</span>
            <span class="system-copy">
              <span class="system-title">Caché Redis</span>
              <span class="system-summary">Almacena respuestas del mock en Redis para evitar llamadas repetidas.</span>
            </span>
            <span class="system-chevron" aria-hidden="true">⌄</span>
          </button>
          <div id="system-cache-detail" class="system-detail">
            <div class="system-detail-inner">
              <ul>
                <li>Patrón cache-aside: primero busca en Redis, si no está va al mock y guarda el resultado.</li>
                <li>Claves granulares por nivel: clubs:{placeId}, courts:{clubId}, slots:{clubId}:{courtId}:{date}.</li>
                <li>TTLs diferenciados: clubes 1 hora, canchas 30 min, slots 5 min.</li>
                <li>Jitter ±10% en TTLs para evitar que muchas claves expiren al mismo tiempo (cache stampede).</li>
                <li>Stale fallback: guarda copia de 7 días; si el mock se cae, sirve datos viejos antes que un error.</li>
                <li>Índices inversos: club-place:{clubId} para saber a qué zona pertenece un club sin consultarlo.</li>
              </ul>
            </div>
          </div>
        </article>

        <article class="system-item">
          <button class="system-trigger" type="button" aria-expanded="false" aria-controls="system-parallel-detail">
            <span class="system-icon" aria-hidden="true">⚡</span>
            <span class="system-copy">
              <span class="system-title">Paralelización con Promise.all</span>
              <span class="system-summary">Consulta canchas y slots en paralelo en vez de secuencialmente.</span>
            </span>
            <span class="system-chevron" aria-hidden="true">⌄</span>
          </button>
          <div id="system-parallel-detail" class="system-detail">
            <div class="system-detail-inner">
              <ul>
                <li>Antes: cada club esperaba al anterior → zona grande tardaba ~18 segundos.</li>
                <li>Ahora: todas las canchas se consultan a la vez, luego todos los slots a la vez.</li>
                <li>Resultado: zona grande pasó de timeout (+60s) a 4.4 segundos en caché frío.</li>
                <li>La lógica de caché dentro de cada llamada no cambia; Promise.all solo paraleliza las llamadas.</li>
              </ul>
            </div>
          </div>
        </article>

        <article class="system-item">
          <button class="system-trigger" type="button" aria-expanded="false" aria-controls="system-rate-limit-detail">
            <span class="system-icon" aria-hidden="true">🚦</span>
            <span class="system-copy">
              <span class="system-title">Rate limiter distribuido</span>
              <span class="system-summary">Controla que no se superen las 55 requests/minuto al mock.</span>
            </span>
            <span class="system-chevron" aria-hidden="true">⌄</span>
          </button>
          <div id="system-rate-limit-detail" class="system-detail">
            <div class="system-detail-inner">
              <ul>
                <li>Token bucket almacenado en Redis, compartido entre todas las instancias.</li>
                <li>Antes de cada llamada al mock se consume un token; si no hay tokens, espera.</li>
                <li>55 rpm en vez de 60 para tener margen ante diferencias de reloj y eventos simultáneos.</li>
                <li>Script Lua en Redis para que el consumo sea atómico: ninguna instancia puede “robar” tokens.</li>
                <li>Se aplica en HTTPAlquilaTuCanchaClient, por lo que protege tanto búsquedas como refreshes por eventos.</li>
              </ul>
            </div>
          </div>
        </article>

        <article class="system-item">
          <button class="system-trigger" type="button" aria-expanded="false" aria-controls="system-dedup-detail">
            <span class="system-icon" aria-hidden="true">🔀</span>
            <span class="system-copy">
              <span class="system-title">Request coalescing</span>
              <span class="system-summary">Si 10 requests llegan al mismo tiempo para la misma búsqueda, solo una va al mock.</span>
            </span>
            <span class="system-chevron" aria-hidden="true">⌄</span>
          </button>
          <div id="system-dedup-detail" class="system-detail">
            <div class="system-detail-inner">
              <ul>
                <li>Mantiene un Map de key → Promise en vuelo.</li>
                <li>Si la clave ya tiene una Promise activa, las requests siguientes reciben esa misma Promise.</li>
                <li>Cuando resuelve o rechaza, la entrada se elimina del Map.</li>
                <li>Clave usada: search:{placeId}:{date}.</li>
                <li>En memoria (no Redis) porque es por instancia y no necesita coordinación distribuida.</li>
                <li>Resultado: 10 requests simultáneas con caché frío → 1 sola llamada al mock; las 9 restantes esperan.</li>
              </ul>
            </div>
          </div>
        </article>

        <article class="system-item">
          <button class="system-trigger" type="button" aria-expanded="false" aria-controls="system-circuit-detail">
            <span class="system-icon" aria-hidden="true">🔌</span>
            <span class="system-copy">
              <span class="system-title">Circuit breaker</span>
              <span class="system-summary">Si el mock falla 5 veces seguidas, deja de intentar y sirve stale directamente.</span>
            </span>
            <span class="system-chevron" aria-hidden="true">⌄</span>
          </button>
          <div id="system-circuit-detail" class="system-detail">
            <div class="system-detail-inner">
              <ul>
                <li>Tres estados: CLOSED (normal), OPEN (mock caído), HALF_OPEN (probando recuperación).</li>
                <li>Se abre después de 5 fallos consecutivos.</li>
                <li>Permanece abierto 30 segundos, luego pasa a HALF_OPEN.</li>
                <li>En HALF_OPEN deja pasar una request de prueba; si funciona vuelve a CLOSED.</li>
                <li>Cuando está OPEN no consume tokens del rate limiter: evita gastar cuota en requests que van a fallar.</li>
                <li>Los 404 de slots cuentan como éxito (disponibilidad vacía, no error).</li>
              </ul>
            </div>
          </div>
        </article>

        <article class="system-item">
          <button class="system-trigger" type="button" aria-expanded="false" aria-controls="system-events-detail">
            <span class="system-icon" aria-hidden="true">📡</span>
            <span class="system-copy">
              <span class="system-title">Manejo de eventos</span>
              <span class="system-summary">El mock avisa cuando hay cambios: el sistema actualiza el caché sin esperar que expire.</span>
            </span>
            <span class="system-chevron" aria-hidden="true">⌄</span>
          </button>
          <div id="system-events-detail" class="system-detail">
            <div class="system-detail-inner">
              <ul>
                <li>booking_created / booking_cancelled: invalida slots:{clubId}:{courtId}:{date} y refresca desde el mock.</li>
                <li>court_updated: invalida courts:{clubId} y refresca las canchas del club.</li>
                <li>club_updated: actualiza info estática del club; si cambia openhours invalida slots de los próximos 7 días de todas las canchas del club.</li>
                <li>La invalidación conserva la copia stale; si el refresh falla, el dato viejo sigue disponible.</li>
                <li>El índice club-place:{clubId} permite encontrar el placeId de un club aunque el evento no lo incluya.</li>
              </ul>
            </div>
          </div>
        </article>
      </div>
    </section>

    <section class="activity card">
      <div class="card-title"><h2>Activity log</h2><span class="eyebrow">Últimos eventos</span></div>
      <div class="activity-controls">
        <input id="log-search" class="log-search" type="search" placeholder="Buscar en el log..." autocomplete="off">
        <button id="log-toggle" class="log-toggle" type="button">Ver todos</button>
      </div>
      <div id="log-count" class="log-count">Mostrando 0 de 0 eventos</div>
      <div id="activity-list" class="activity-list">
        <div class="empty-log">Sin actividad reciente</div>
      </div>
    </section>
  </main>

  <script>
    const byId = (id) => document.getElementById(id);
    const setText = (id, value) => { byId(id).textContent = value; };
    const toPercent = (value) => Math.max(0, Math.min(100, Number.parseFloat(value) || 0));
    let allLogEntries = [];
    let showAllLogs = false;

    function render(metrics) {
      setText('cache-hits', metrics.cache.hits);
      setText('cache-misses', metrics.cache.misses);
      setText('cache-stale', metrics.cache.staleServed);
      setText('cache-rate', metrics.cache.hitRate);
      setText('cache-rate-label', metrics.cache.hitRate);
      byId('cache-progress').style.width = toPercent(metrics.cache.hitRate) + '%';

      const tokens = Math.max(0, Math.min(55, metrics.rateLimit.tokensAvailable));
      setText('rate-tokens', tokens);
      setText('rate-consumed', metrics.rateLimit.requestsConsumed);
      setText('tokens-label', tokens + ' / 55');
      byId('tokens-progress').style.width = (tokens / 55 * 100) + '%';

      const state = metrics.circuitBreaker.state;
      const badge = byId('circuit-state');
      badge.textContent = state;
      badge.className = 'badge ' + state.toLowerCase().replace('_', '-');
      setText('circuit-failures', metrics.circuitBreaker.failures);
      setText('circuit-success', metrics.circuitBreaker.successRate);
      setText('circuit-total', metrics.circuitBreaker.totalRequests);
      setText(
        'circuit-last',
        metrics.circuitBreaker.lastFailure
          ? new Date(metrics.circuitBreaker.lastFailure).toLocaleString('es-AR')
          : 'Nunca',
      );

      setText('dedup-active', metrics.deduplicator.activeKeys);
      setText('dedup-total', metrics.deduplicator.totalDeduplicated);
      setText('updated-at', 'Actualizado ' + new Date().toLocaleTimeString('es-AR'));
      byId('live-dot').classList.remove('error');
      byId('error-message').classList.remove('visible');
    }

    function renderVisibleLog() {
      const container = byId('activity-list');
      container.replaceChildren();
      const query = byId('log-search').value.trim().toLocaleLowerCase('es-AR');
      const ordered = [...allLogEntries].reverse();
      const filtered = query
        ? ordered.filter((entry) =>
            (entry.type + ' ' + entry.detail).toLocaleLowerCase('es-AR').includes(query),
          )
        : ordered;
      const visible = query || showAllLogs ? filtered : filtered.slice(0, 8);

      setText('log-count', 'Mostrando ' + visible.length + ' de ' + allLogEntries.length + ' eventos');
      const toggle = byId('log-toggle');
      toggle.textContent = showAllLogs ? 'Ver menos' : 'Ver todos';
      toggle.disabled = Boolean(query) || allLogEntries.length <= 8;

      if (visible.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-log';
        empty.textContent = query ? 'No hay eventos que coincidan con la búsqueda' : 'Sin actividad reciente';
        container.appendChild(empty);
        return;
      }

      visible.forEach((entry) => {
        const row = document.createElement('div');
        row.className = 'log-entry';

        const time = document.createElement('span');
        time.className = 'log-time';
        time.textContent = new Date(entry.timestamp).toLocaleTimeString('es-AR');

        const badge = document.createElement('span');
        const badgeType = entry.type.startsWith('circuit_')
          ? 'circuit'
          : entry.type.replaceAll('_', '-');
        badge.className = 'log-badge ' + badgeType;
        badge.textContent = entry.type.replaceAll('_', ' ');

        const detail = document.createElement('span');
        detail.className = 'log-detail';
        detail.textContent = entry.detail;

        row.append(time, badge, detail);
        container.appendChild(row);
      });
    }

    function renderLog(entries) {
      allLogEntries = entries.slice(-50);
      renderVisibleLog();
    }

    byId('log-search').addEventListener('input', renderVisibleLog);
    byId('log-toggle').addEventListener('click', () => {
      showAllLogs = !showAllLogs;
      renderVisibleLog();
    });

    document.querySelectorAll('.system-trigger').forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const item = trigger.closest('.system-item');
        const isOpen = item.classList.toggle('open');
        trigger.setAttribute('aria-expanded', String(isOpen));
      });
    });

    async function refreshMetrics() {
      try {
        const responses = await Promise.all([
          fetch('/metrics', { cache: 'no-store' }),
          fetch('/metrics/log', { cache: 'no-store' }),
        ]);
        if (!responses[0].ok || !responses[1].ok) {
          throw new Error('No se pudieron consultar las métricas');
        }
        const payloads = await Promise.all(responses.map((response) => response.json()));
        render(payloads[0]);
        renderLog(payloads[1]);
      } catch (error) {
        byId('live-dot').classList.add('error');
        setText('updated-at', 'Sin conexión · ' + new Date().toLocaleTimeString('es-AR'));
        const message = byId('error-message');
        message.textContent = 'No se pudieron actualizar las métricas: ' + error.message;
        message.classList.add('visible');
      }
    }

    refreshMetrics();
    setInterval(refreshMetrics, 5000);
  </script>
</body>
</html>`;
  }
}

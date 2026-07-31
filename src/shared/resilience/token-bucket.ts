import { Clock, systemClock } from './clock';

// Agregado por Iván Bazán: token bucket para no superar nunca el límite del upstream.
//
// Por qué encolar en vez de rechazar: un 429 del mock no es un reintento perdido, es presupuesto
// perdido PARA SIEMPRE. `mock/server.js:16-29` incrementa el contador en toda request pero sólo
// agenda el decremento en el camino aceptado, así que cada rechazo baja el techo efectivo de forma
// permanente. Esperar 2 segundos es gratis; comerse un 429 degrada el upstream para todos.
//
// Por qué el margen (45 de 60): por lo mismo. Errar por conservador cuesta latencia; errar por el
// otro lado es irreversible hasta reiniciar el mock.
export interface TokenBucketOptions {
  capacity: number;
  refillPerMinute: number;
  clock?: Clock;
}

export class TokenBucket {
  private readonly capacity: number;
  private readonly tokensPerMs: number;
  private readonly clock: Clock;

  private tokens: number;
  private lastRefillMs: number;

  // Agregado por Iván Bazán: cadena de turnos que serializa las adquisiciones. Sin esto, N
  // llamadas concurrentes leerían el mismo contador antes de que ninguna lo decremente y saldrían
  // todas juntas — el limiter no limitaría nada bajo la única condición que importa, que es
  // justamente la concurrencia. Además da orden FIFO, así que no hay inanición.
  private tail: Promise<void> = Promise.resolve();

  constructor(options: TokenBucketOptions) {
    this.capacity = Math.max(1, options.capacity);
    this.tokensPerMs = options.refillPerMinute / 60_000;
    this.clock = options.clock ?? systemClock;
    // Arranca lleno: al levantar el servicio no hay deuda con el upstream.
    this.tokens = this.capacity;
    this.lastRefillMs = this.clock.now();
  }

  async acquire(): Promise<void> {
    const turnoPrevio = this.tail;
    let liberarTurno!: () => void;
    this.tail = new Promise<void>((resolve) => {
      liberarTurno = resolve;
    });

    await turnoPrevio;

    try {
      this.refill();
      if (this.tokens < 1) {
        await this.clock.sleep(this.msHastaProximoToken());
        this.refill();
      }
      this.tokens -= 1;
    } finally {
      liberarTurno();
    }
  }

  // Expuesto para observabilidad y tests; no forma parte del camino de adquisición.
  get disponibles(): number {
    this.refill();
    return Math.floor(this.tokens);
  }

  private refill(): void {
    const ahora = this.clock.now();
    const transcurrido = ahora - this.lastRefillMs;
    if (transcurrido <= 0) {
      return;
    }
    this.tokens = Math.min(
      this.capacity,
      this.tokens + transcurrido * this.tokensPerMs,
    );
    this.lastRefillMs = ahora;
  }

  private msHastaProximoToken(): number {
    return Math.ceil((1 - this.tokens) / this.tokensPerMs);
  }
}

export class RateLimitExceededError extends Error {
  constructor() {
    super('Se agotó la espera por cuota disponible');
    this.name = 'RateLimitExceededError';
  }
}

export interface RateLimiterOptions {
  /** Requests permitidas por ventana. */
  limit: number;
  /** Tamaño de la ventana en milisegundos. */
  windowMs: number;
  /**
   * Máximo que una request acepta esperar en la cola antes de rendirse. Sin
   * este tope, un pico de tráfico con el cache frío deja pedidos colgados
   * varios minutos, que es peor que fallar rápido y responder con datos
   * viejos.
   */
  maxWaitMs: number;
  /**
   * Porción del presupuesto que puede usar el trabajo de fondo (0 a 1).
   *
   * Con 0.6, el precalentado se frena al llegar al 60% de la cuota y el 40%
   * restante queda reservado para el tráfico real. Así el de fondo aprovecha
   * lo que sobra sin llegar a robarle el turno a un usuario.
   */
  backgroundRatio?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Limitador de salida por ventana deslizante.
 *
 * La mock corta a 60 requests por minuto. Reintentar los 429 ayuda, pero es
 * reaccionar tarde: cada 429 ya gastó una request. Este limitador ataca la
 * causa, espaciando la salida para no pasarse del presupuesto.
 *
 * Se usa una ventana deslizante y no un contador que se resetea, porque así
 * es como cuenta la mock: cada request libera su cupo 60 segundos después.
 */
export class RateLimiter {
  private timestamps: number[] = [];
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: RateLimiterOptions) {
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
  }

  async acquire(priority: 'user' | 'background' = 'user'): Promise<void> {
    const deadline = this.now() + this.options.maxWaitMs;
    const limit = this.limitFor(priority);

    for (;;) {
      this.forget();

      if (this.timestamps.length < limit) {
        this.timestamps.push(this.now());
        return;
      }

      const waitMs = this.timeUntilFreeSlot(limit);
      if (this.now() + waitMs > deadline) {
        throw new RateLimitExceededError();
      }

      await this.sleep(waitMs);
    }
  }

  /** Descarta los registros que ya salieron de la ventana. */
  private forget(): void {
    const cutoff = this.now() - this.options.windowMs;
    this.timestamps = this.timestamps.filter((t) => t > cutoff);
  }

  private limitFor(priority: 'user' | 'background'): number {
    if (priority === 'user') {
      return this.options.limit;
    }
    const ratio = this.options.backgroundRatio ?? 1;
    // Al menos 1, o el trabajo de fondo nunca avanzaría.
    return Math.max(1, Math.floor(this.options.limit * ratio));
  }

  /**
   * Cuánto falta para que se libere un lugar. Con `limit` reducido puede haber
   * más registros que el límite, así que hay que mirar el que corresponde.
   */
  private timeUntilFreeSlot(limit: number): number {
    const oldest = this.timestamps[this.timestamps.length - limit];
    return Math.max(1, oldest + this.options.windowMs - this.now());
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

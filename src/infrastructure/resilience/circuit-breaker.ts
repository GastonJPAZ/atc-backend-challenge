export class CircuitOpenError extends Error {
  constructor(service: string) {
    super(`El circuito hacia ${service} está abierto`);
    this.name = 'CircuitOpenError';
  }
}

export interface CircuitBreakerOptions {
  /** Fallas consecutivas necesarias para abrir el circuito. */
  failureThreshold: number;
  /** Cuánto queda abierto antes de dejar pasar una prueba. */
  openMs: number;
  /**
   * Decide qué errores cuentan como falla del servicio. Por defecto, todos.
   *
   * Sirve para no contar errores que son decisión nuestra y no del servicio:
   * si cortamos una request porque nos quedamos sin cuota, la mock no falló y
   * no corresponde abrir el circuito por eso.
   */
  isServiceFailure?: (err: unknown) => boolean;
  /** Inyectable para poder testear sin esperas reales. */
  now?: () => number;
}

type State = 'closed' | 'open' | 'half-open';

/**
 * Circuit breaker: deja de insistirle a un servicio que viene fallando.
 *
 * Cuando la mock está caída, seguir mandándole requests solo suma latencia
 * (cada una espera el timeout completo) y mantiene ocupado al servicio que
 * está tratando de recuperarse. Con el circuito abierto fallamos al instante,
 * y el cliente cacheado responde con los datos viejos.
 *
 * Los tres estados:
 *   closed    → todo normal, las requests pasan
 *   open      → falla al instante, sin tocar la red
 *   half-open → deja pasar UNA request de prueba; si anda, vuelve a closed
 *
 * https://martinfowler.com/bliki/CircuitBreaker.html
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private probing = false;
  private readonly now: () => number;
  private readonly isServiceFailure: (err: unknown) => boolean;

  constructor(
    private readonly service: string,
    private readonly options: CircuitBreakerOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.isServiceFailure = options.isServiceFailure ?? (() => true);
  }

  get state(): State {
    if (this.failures < this.options.failureThreshold) {
      return 'closed';
    }
    return this.now() - this.openedAt >= this.options.openMs
      ? 'half-open'
      : 'open';
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const state = this.state;

    if (state === 'open') {
      throw new CircuitOpenError(this.service);
    }

    // En half-open dejamos pasar una sola prueba: si el servicio sigue caído,
    // no tiene sentido mandarle todo el tráfico de golpe.
    if (state === 'half-open') {
      if (this.probing) {
        throw new CircuitOpenError(this.service);
      }
      this.probing = true;
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      if (this.isServiceFailure(err)) {
        this.onFailure();
      }
      throw err;
    } finally {
      this.probing = false;
    }
  }

  private onSuccess(): void {
    this.failures = 0;
  }

  private onFailure(): void {
    this.failures++;
    if (this.failures >= this.options.failureThreshold) {
      // Vale tanto para la apertura inicial como para cuando falla la prueba
      // en half-open: en ese caso arranca de nuevo la ventana de espera.
      this.openedAt = this.now();
    }
  }
}

import { Clock, systemClock } from './clock';

// Agregado por Iván Bazán: tipo propio para que quien lo reciba distinga "no lo intenté" de "lo
// intenté y falló". La diferencia importa para decidir si vale la pena servir stale.
export class CircuitOpenError extends Error {
  constructor(readonly reabreEnMs: number) {
    super(
      `Circuito abierto: no se consulta al upstream por ${reabreEnMs}ms más`,
    );
    this.name = 'CircuitOpenError';
    Object.setPrototypeOf(this, CircuitOpenError.prototype);
  }
}

export interface CircuitBreakerOptions {
  failureThreshold: number;
  cooldownMs: number;
  clock?: Clock;
  onStateChange?: (estado: EstadoCircuito) => void;
}

export type EstadoCircuito = 'cerrado' | 'abierto' | 'semiabierto';

// Agregado por Iván Bazán: circuit breaker de tres estados. Más allá de "no llamar a algo caído":
// con el upstream sin responder, cada llamada ocupa un slot de concurrencia y un token hasta agotar
// su timeout, y el fan-out de una búsqueda son 24 timeouts en cola.
export class CircuitBreaker {
  private estado: EstadoCircuito = 'cerrado';
  private fallosConsecutivos = 0;
  private abiertoDesdeMs = 0;

  private readonly clock: Clock;

  constructor(private readonly options: CircuitBreakerOptions) {
    this.clock = options.clock ?? systemClock;
  }

  get estadoActual(): EstadoCircuito {
    return this.estado;
  }

  async execute<T>(task: () => Promise<T>): Promise<T> {
    if (this.estado === 'abierto') {
      const transcurrido = this.clock.now() - this.abiertoDesdeMs;
      if (transcurrido < this.options.cooldownMs) {
        throw new CircuitOpenError(this.options.cooldownMs - transcurrido);
      }
      // Cumplido el enfriamiento pasa UNA sonda; si sigue caído, reabre gastando una sola request.
      this.cambiarA('semiabierto');
    }

    try {
      const resultado = await task();
      this.alExito();
      return resultado;
    } catch (error) {
      this.alFallo();
      throw error;
    }
  }

  private alExito(): void {
    this.fallosConsecutivos = 0;
    if (this.estado !== 'cerrado') {
      this.cambiarA('cerrado');
    }
  }

  private alFallo(): void {
    // En semiabierto reabre de inmediato: la sonda ya demostró que el upstream sigue mal.
    if (this.estado === 'semiabierto') {
      this.abrir();
      return;
    }

    this.fallosConsecutivos++;
    if (this.fallosConsecutivos >= this.options.failureThreshold) {
      this.abrir();
    }
  }

  private abrir(): void {
    this.abiertoDesdeMs = this.clock.now();
    this.fallosConsecutivos = 0;
    this.cambiarA('abierto');
  }

  private cambiarA(estado: EstadoCircuito): void {
    if (this.estado === estado) {
      return;
    }
    this.estado = estado;
    this.options.onStateChange?.(estado);
  }
}

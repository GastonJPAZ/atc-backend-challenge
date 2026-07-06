// Espera `ms` milisegundos (inyectable en los tests).
export type Sleeper = (ms: number) => Promise<void>;

const realSleep: Sleeper = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

// Limita la tasa dejando un gap mínimo entre llamadas.
export class RateLimiter {
  private nextSlot = 0;

  constructor(
    private readonly minGapMs: number,
    private readonly sleep: Sleeper = realSleep,
  ) {}

  // Espera hasta que el próximo turno esté disponible.
  async acquire(now: number = Date.now()): Promise<void> {
    const wait = Math.max(0, this.nextSlot - now);
    this.nextSlot = Math.max(now, this.nextSlot) + this.minGapMs;
    if (wait > 0) {
      await this.sleep(wait);
    }
  }
}

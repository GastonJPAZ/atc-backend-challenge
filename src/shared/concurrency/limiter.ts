// Agregado por Iván Bazán: semáforo asincrónico para acotar la concurrencia del fan-out. Propio y
// no `p-limit` porque son ~25 líneas sin dependencias transitivas. Vive en `shared/` porque es una
// primitiva async pura: importarla desde `infrastructure/` invertiría la dependencia, ya que la
// consume un handler de dominio.

export type LimitedTask<T> = () => Promise<T>;
export type Limiter = <T>(task: LimitedTask<T>) => Promise<T>;

export function createLimiter(maxConcurrent: number): Limiter {
  // Un límite de 0 o negativo dejaría todo encolado para siempre.
  const limit = Math.max(1, Math.floor(maxConcurrent));

  let active = 0;
  const waiting: Array<() => void> = [];

  // Agregado por Iván Bazán: al liberar se TRANSFIERE el permiso al primero en la cola en vez de
  // decrementar `active`. Con decremento + incremento hay un salto de microtask entre medio, y un
  // tercero que llegue ahí vería `active` bajo el límite y arrancaría: `limit + 1` en vuelo.
  const release = (): void => {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      active--;
    }
  };

  return async function run<T>(task: LimitedTask<T>): Promise<T> {
    if (active < limit) {
      active++;
    } else {
      // FIFO: preserva el orden de llegada y evita la inanición.
      await new Promise<void>((resolve) => waiting.push(resolve));
    }

    try {
      return await task();
    } finally {
      // En `finally` para que una tarea que falla devuelva su permiso: si no, cada error filtraría
      // uno y el limiter se estrangularía solo.
      release();
    }
  };
}

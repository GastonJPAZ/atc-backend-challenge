// Agregado por Iván Bazán: semáforo asincrónico para acotar la concurrencia del fan-out.
//
// Por qué propio y no `p-limit`: son ~25 líneas sin dependencias transitivas, contra sumar un
// paquete al `package.json` y reescribir `yarn.lock` en una entrega que se revisa a mano. El
// churn del lockfile competiría con el diff real por la atención del revisor.
//
// Por qué vive en `shared/` y no en `infrastructure/`: es una primitiva async pura, sin I/O ni
// framework. El handler es de dominio, así que importarla desde `infrastructure/` invertiría la
// dependencia (dominio → infraestructura) y rompería la arquitectura hexagonal. Tampoco es lógica
// de negocio, así que meterla en `domain/` mentiría sobre lo que es.

export type LimitedTask<T> = () => Promise<T>;
export type Limiter = <T>(task: LimitedTask<T>) => Promise<T>;

export function createLimiter(maxConcurrent: number): Limiter {
  // Agregado por Iván Bazán: un límite de 0 o negativo dejaría todo encolado para siempre;
  // se normaliza a 1 (ejecución en serie) porque colgarse en silencio es el peor modo de fallo.
  const limit = Math.max(1, Math.floor(maxConcurrent));

  let active = 0;
  const waiting: Array<() => void> = [];

  // Agregado por Iván Bazán: al liberar se TRANSFIERE el permiso al primero en la cola en vez de
  // decrementar `active`. Si se decrementara y después el que espera volviera a incrementar, entre
  // esas dos operaciones hay un salto de microtask: un tercero que llegue en el medio vería
  // `active` por debajo del límite y arrancaría, dejando `limit + 1` tareas en vuelo. La
  // transferencia hace que `active` nunca baje mientras haya alguien esperando.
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
      // FIFO: preserva el orden de llegada, así el comportamiento es predecible y no hay inanición.
      await new Promise<void>((resolve) => waiting.push(resolve));
    }

    try {
      return await task();
    } finally {
      // Agregado por Iván Bazán: en `finally` para que una tarea que falla también devuelva su
      // permiso. Si no, cada error filtraría un permiso y el limiter se estrangularía solo.
      release();
    }
  };
}

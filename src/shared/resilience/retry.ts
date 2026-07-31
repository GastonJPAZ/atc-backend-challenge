import { Clock, systemClock } from './clock';

// Agregado por Iván Bazán: reintento con backoff exponencial y jitter.
//
// Dos reglas que definen si esto ayuda o empeora las cosas:
//
// 1. Sólo se reintenta lo TRANSITORIO. Reintentar un 404 o un 400 es gastar presupuesto del rate
//    limit en una respuesta que no va a cambiar — y contra este mock, gastar presupuesto de más es
//    irreversible.
// 2. El jitter no es opcional. Sin él, N clientes que fallan al mismo tiempo reintentan al mismo
//    tiempo: el backoff los mantiene sincronizados en oleadas y la saturación se perpetúa. Se usa
//    "full jitter" (delay aleatorio en [0, tope)) que es el que mejor dispersa según la literatura
//    de Amazon sobre timeouts y reintentos.
export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  isRetryable: (error: unknown) => boolean;
  clock?: Clock;
  random?: () => number;
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
}

export async function retry<T>(
  task: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const clock = options.clock ?? systemClock;
  const random = options.random ?? Math.random;
  const intentos = Math.max(1, options.maxAttempts);

  let ultimoError: unknown;

  for (let intento = 0; intento < intentos; intento++) {
    try {
      return await task();
    } catch (error) {
      ultimoError = error;

      const esUltimo = intento === intentos - 1;
      if (esUltimo || !options.isRetryable(error)) {
        throw error;
      }

      const tope = Math.min(
        options.maxDelayMs,
        options.baseDelayMs * Math.pow(2, intento),
      );
      const espera = Math.floor(random() * tope);
      options.onRetry?.(intento + 1, espera, error);
      await clock.sleep(espera);
    }
  }

  // Inalcanzable: el bucle sale por `return` o por `throw`. Está por exhaustividad del tipo.
  throw ultimoError;
}

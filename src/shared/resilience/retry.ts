import { Clock, systemClock } from './clock';

// Agregado por Iván Bazán: reintento con backoff exponencial y FULL JITTER (delay aleatorio en
// [0, tope)). El jitter no es opcional: sin él, N clientes que fallan a la vez reintentan a la vez y
// el backoff los mantiene sincronizados en oleadas, perpetuando la saturación. Se sigue la
// recomendación de la Builders' Library de Amazon sobre timeouts y reintentos.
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

  throw ultimoError;
}

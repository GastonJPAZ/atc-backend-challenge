export interface RetryOptions {
  /** Cantidad total de intentos, incluyendo el primero. */
  attempts: number;
  /** Base del backoff exponencial, en milisegundos. */
  baseDelayMs: number;
  /** Espera extra cuando el error es un 429. */
  rateLimitDelayMs: number;
  /** Inyectable para poder testear sin esperar de verdad. */
  sleep?: (ms: number) => Promise<void>;
  /** Se llama antes de cada reintento, para loguear. */
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
}

/**
 * Reintenta una operación con backoff exponencial y jitter.
 *
 * Solo reintenta errores transitorios: rate limit (429), errores del servidor
 * (5xx) y fallas de red o timeouts. Un 404 no se reintenta, porque volver a
 * pedir lo mismo va a dar 404 de nuevo y encima gasta cuota.
 *
 * El jitter (ruido aleatorio en la espera) evita el "thundering herd": si N
 * requests fallan al mismo tiempo y todas reintentan exactamente a los 500 ms,
 * vuelven a caer todas juntas sobre el servicio.
 * https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
 */
export async function retry<T>(
  fn: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;

      const isLastAttempt = attempt === options.attempts;
      if (isLastAttempt || !isRetryable(err)) {
        throw err;
      }

      const delay = delayFor(attempt, err, options);
      options.onRetry?.(attempt, delay, err);
      await sleep(delay);
    }
  }

  throw lastError;
}

export function isRetryable(err: unknown): boolean {
  // Quedarse sin cuota no es un error transitorio del servicio: ya esperamos
  // lo que estábamos dispuestos a esperar. Reintentar solo alarga la agonía.
  if ((err as Error)?.name === 'RateLimitExceededError') {
    return false;
  }

  const status = statusOf(err);

  if (status === undefined) {
    // Sin respuesta: se cayó la conexión o hubo timeout. Vale reintentar.
    return true;
  }

  return status === 429 || status >= 500;
}

function delayFor(
  attempt: number,
  err: unknown,
  options: RetryOptions,
): number {
  // Ante un 429 hay que esperar más: la cuota de la mock se libera con el
  // paso del tiempo, así que insistir enseguida solo empeora las cosas.
  const base =
    statusOf(err) === 429 ? options.rateLimitDelayMs : options.baseDelayMs;

  const exponential = base * Math.pow(2, attempt - 1);
  const jitter = Math.random() * base;

  return Math.round(exponential + jitter);
}

function statusOf(err: unknown): number | undefined {
  return (err as { response?: { status?: number } })?.response?.status;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// Agregado por Iván Bazán: reloj inyectable compartido por las tres primitivas de resiliencia
// (token bucket, retry con backoff y circuit breaker). Las tres razonan sobre el paso del tiempo,
// y probarlas con el reloj real significaría tests que tardan segundos y que fallan de forma
// intermitente según la carga de la máquina. Con el reloj inyectado, "pasó un minuto" es una
// asignación y el test es determinista.
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

// Agregado por Iván Bazán: token opcional de Nest. No se registra en `app.module` a propósito:
// con `@Optional()` la inyección resuelve `undefined` y el parámetro cae en su valor por defecto
// (`systemClock`). Los tests, que construyen las clases a mano, pasan un reloj falso. Así se puede
// probar el vencimiento de frescura sin esperar tiempo real y sin ceremonia de DI en producción.
export const CLOCK = 'CLOCK';

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      // `unref` para que un sleep pendiente no impida que el proceso termine. Ya nos pasó una vez
      // en este proyecto con un timer de ioredis que dejaba a Jest colgado.
      const timer = setTimeout(resolve, ms);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    }),
};

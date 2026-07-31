// Agregado por Iván Bazán: reloj inyectable compartido por las tres primitivas de resiliencia. Las
// tres razonan sobre el paso del tiempo, y probarlas con el reloj real daría tests que tardan
// segundos y fallan de forma intermitente. Con el reloj inyectado, "pasó un minuto" es una
// asignación y el test es determinista. Es la razón por la que no hay un solo `sleep()` en la suite.
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

// Token opcional: no se registra en `app.module`, así que `@Optional()` resuelve `undefined` y cae
// en `systemClock`. Los tests construyen las clases a mano y pasan un reloj falso.
export const CLOCK = 'CLOCK';

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      // `unref` para que un sleep pendiente no impida que el proceso termine.
      const timer = setTimeout(resolve, ms);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    }),
};

import { Clock } from './clock';

// Agregado por Iván Bazán: reloj falso para los tests de resiliencia. La clave está en que
// `sleep` NO espera: registra cuánto se pidió dormir y adelanta el reloj al instante. Así un test
// que ejercita un backoff de 30 segundos corre en microsegundos y siempre da el mismo resultado.
//
// Vive junto al código y no en `test/` porque lo consumen specs de `src/`, y porque el `Clock` que
// implementa es parte del contrato de este módulo.
export interface TestClock extends Clock {
  readonly dormidas: number[];
  avanzar(ms: number): void;
}

export function crearRelojFalso(inicio = 0): TestClock {
  let ahora = inicio;
  const dormidas: number[] = [];

  return {
    dormidas,
    now: () => ahora,
    sleep: async (ms: number) => {
      dormidas.push(ms);
      ahora += ms;
    },
    avanzar: (ms: number) => {
      ahora += ms;
    },
  };
}

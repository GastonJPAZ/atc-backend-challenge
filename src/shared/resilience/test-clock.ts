import { Clock } from './clock';

// Agregado por Iván Bazán: reloj falso donde `sleep` NO espera — registra cuánto se pidió dormir y
// adelanta el reloj al instante. Un test que ejercita un backoff de 30s corre en microsegundos.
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

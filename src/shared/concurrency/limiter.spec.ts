import { createLimiter } from './limiter';

// Agregado por Iván Bazán: specs del semáforo. Todo el control es por promesas diferidas y no por
// temporizadores: no hay `sleep()` ni relojes falsos, así que los tests son deterministas y no
// tienen carrera con el scheduler. `flush()` vacía la cola de microtasks pendiente.
const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createLimiter', () => {
  it('arranca hasta `maxConcurrent` tareas y encola el resto', async () => {
    const limit = createLimiter(2);
    const gates = [deferred(), deferred(), deferred()];
    const started: number[] = [];

    const running = gates.map((gate, index) =>
      limit(() => {
        started.push(index);
        return gate.promise;
      }),
    );

    await flush();
    expect(started).toEqual([0, 1]);

    gates[0].resolve();
    await flush();
    expect(started).toEqual([0, 1, 2]);

    gates[1].resolve();
    gates[2].resolve();
    await Promise.all(running);
  });

  it('nunca supera el límite, ni cuando se liberan varias tareas a la vez', async () => {
    const limit = createLimiter(3);
    const gates = Array.from({ length: 10 }, () => deferred());
    let inFlight = 0;
    let peak = 0;

    const running = gates.map((gate) =>
      limit(async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        try {
          await gate.promise;
        } finally {
          inFlight--;
        }
      }),
    );

    await flush();
    expect(peak).toBe(3);

    // Liberar las 10 de golpe es el caso que rompe una implementación que decrementa el contador
    // antes de que el siguiente en la cola lo vuelva a incrementar.
    gates.forEach((gate) => gate.resolve());
    await Promise.all(running);

    expect(peak).toBe(3);
    expect(inFlight).toBe(0);
  });

  it('respeta el orden de llegada (FIFO) al desencolar', async () => {
    const limit = createLimiter(1);
    const gates = Array.from({ length: 3 }, () => deferred());
    const started: number[] = [];

    const running = gates.map((gate, index) =>
      limit(() => {
        started.push(index);
        return gate.promise;
      }),
    );

    await flush();
    expect(started).toEqual([0]);

    gates[0].resolve();
    await flush();
    expect(started).toEqual([0, 1]);

    gates[1].resolve();
    await flush();
    expect(started).toEqual([0, 1, 2]);

    gates[2].resolve();
    await Promise.all(running);
  });

  it('devuelve el permiso cuando la tarea falla (si no, el limiter se estrangula solo)', async () => {
    const limit = createLimiter(1);

    await expect(
      limit(() => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');

    // Con el permiso filtrado esta llamada nunca resolvería y el test moriría por timeout.
    await expect(limit(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });

  it('propaga el valor de la tarea sin tocarlo', async () => {
    const limit = createLimiter(2);
    await expect(limit(() => Promise.resolve([1, 2, 3]))).resolves.toEqual([
      1, 2, 3,
    ]);
  });

  it('normaliza un límite inválido a 1 en vez de colgarse', async () => {
    const limit = createLimiter(0);
    await expect(limit(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });
});

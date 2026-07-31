import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';
import { crearRelojFalso } from './test-clock';

// Agregado por Iván Bazán: specs del circuit breaker. Todo el paso del tiempo es explícito.
describe('CircuitBreaker', () => {
  const fallar = () => Promise.reject(new Error('upstream caído'));
  const funcionar = () => Promise.resolve('ok');

  it('cerrado deja pasar y devuelve el resultado', async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      cooldownMs: 1_000,
      clock: crearRelojFalso(),
    });

    await expect(breaker.execute(funcionar)).resolves.toBe('ok');
    expect(breaker.estadoActual).toBe('cerrado');
  });

  it('un fallo aislado no abre el circuito', async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      cooldownMs: 1_000,
      clock: crearRelojFalso(),
    });

    await expect(breaker.execute(fallar)).rejects.toThrow();

    expect(breaker.estadoActual).toBe('cerrado');
  });

  it('un éxito reinicia la cuenta de fallos', async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      cooldownMs: 1_000,
      clock: crearRelojFalso(),
    });

    await expect(breaker.execute(fallar)).rejects.toThrow();
    await expect(breaker.execute(fallar)).rejects.toThrow();
    await breaker.execute(funcionar);
    await expect(breaker.execute(fallar)).rejects.toThrow();

    expect(breaker.estadoActual).toBe('cerrado');
  });

  it('abre tras alcanzar el umbral de fallos consecutivos', async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      cooldownMs: 1_000,
      clock: crearRelojFalso(),
    });

    await expect(breaker.execute(fallar)).rejects.toThrow();
    await expect(breaker.execute(fallar)).rejects.toThrow();
    await expect(breaker.execute(fallar)).rejects.toThrow();

    expect(breaker.estadoActual).toBe('abierto');
  });

  // Agregado por Iván Bazán: la razón de ser del breaker. Abierto, ni siquiera ejecuta la tarea:
  // no gasta token del rate limit ni ocupa un slot de concurrencia esperando un timeout.
  it('abierto falla rápido sin ejecutar la tarea', async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      cooldownMs: 1_000,
      clock: crearRelojFalso(),
    });
    await expect(breaker.execute(fallar)).rejects.toThrow();

    const tarea = jest.fn().mockResolvedValue('ok');
    await expect(breaker.execute(tarea)).rejects.toBeInstanceOf(
      CircuitOpenError,
    );

    expect(tarea).not.toHaveBeenCalled();
  });

  it('cumplido el enfriamiento deja pasar una sonda y, si anda, cierra', async () => {
    const reloj = crearRelojFalso();
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      cooldownMs: 1_000,
      clock: reloj,
    });
    await expect(breaker.execute(fallar)).rejects.toThrow();

    reloj.avanzar(1_000);

    await expect(breaker.execute(funcionar)).resolves.toBe('ok');
    expect(breaker.estadoActual).toBe('cerrado');
  });

  // Agregado por Iván Bazán: si la sonda falla no hay que esperar a acumular el umbral de nuevo —
  // ya demostró que el upstream sigue mal. Reabrir de inmediato evita gastar N requests más.
  it('si la sonda falla, reabre de inmediato sin volver a acumular fallos', async () => {
    const reloj = crearRelojFalso();
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      cooldownMs: 1_000,
      clock: reloj,
    });
    for (let i = 0; i < 3; i++) {
      await expect(breaker.execute(fallar)).rejects.toThrow();
    }
    expect(breaker.estadoActual).toBe('abierto');

    reloj.avanzar(1_000);
    await expect(breaker.execute(fallar)).rejects.toThrow();

    expect(breaker.estadoActual).toBe('abierto');
  });

  it('informa cuánto falta para reabrir', async () => {
    const reloj = crearRelojFalso();
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      cooldownMs: 5_000,
      clock: reloj,
    });
    await expect(breaker.execute(fallar)).rejects.toThrow();

    reloj.avanzar(2_000);

    await expect(breaker.execute(funcionar)).rejects.toMatchObject({
      name: 'CircuitOpenError',
      reabreEnMs: 3_000,
    });
  });

  it('notifica los cambios de estado para poder observarlos', async () => {
    const reloj = crearRelojFalso();
    const estados: string[] = [];
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      cooldownMs: 1_000,
      clock: reloj,
      onStateChange: (estado) => estados.push(estado),
    });

    await expect(breaker.execute(fallar)).rejects.toThrow();
    reloj.avanzar(1_000);
    await breaker.execute(funcionar);

    expect(estados).toEqual(['abierto', 'semiabierto', 'cerrado']);
  });
});

import { retry } from './retry';
import { crearRelojFalso } from './test-clock';

// Agregado por Iván Bazán: specs del retry. Reloj falso y `random` fijo ⇒ el backoff es una función
// pura de la cantidad de intentos y se puede afirmar sobre los valores exactos.
describe('retry', () => {
  const opcionesBase = {
    maxAttempts: 4,
    baseDelayMs: 100,
    maxDelayMs: 5_000,
    isRetryable: () => true,
    random: () => 1, // sin aleatoriedad: la espera es el tope completo
  };

  it('devuelve al primer intento si no hay error', async () => {
    const reloj = crearRelojFalso();
    const tarea = jest.fn().mockResolvedValue('ok');

    await expect(retry(tarea, { ...opcionesBase, clock: reloj })).resolves.toBe(
      'ok',
    );

    expect(tarea).toHaveBeenCalledTimes(1);
    expect(reloj.dormidas).toEqual([]);
  });

  it('reintenta un error transitorio y devuelve cuando se recupera', async () => {
    const reloj = crearRelojFalso();
    const tarea = jest
      .fn()
      .mockRejectedValueOnce(new Error('503'))
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValue('ok');

    await expect(retry(tarea, { ...opcionesBase, clock: reloj })).resolves.toBe(
      'ok',
    );

    expect(tarea).toHaveBeenCalledTimes(3);
  });

  it('el tope de espera crece exponencialmente', async () => {
    const reloj = crearRelojFalso();
    const tarea = jest.fn().mockRejectedValue(new Error('503'));

    await expect(
      retry(tarea, { ...opcionesBase, clock: reloj }),
    ).rejects.toThrow('503');

    // base 100 ⇒ 100, 200, 400 (el cuarto intento no espera: ya no hay más)
    expect(reloj.dormidas).toEqual([100, 200, 400]);
  });

  it('el tope no supera maxDelayMs', async () => {
    const reloj = crearRelojFalso();
    const tarea = jest.fn().mockRejectedValue(new Error('503'));

    await expect(
      retry(tarea, {
        ...opcionesBase,
        maxAttempts: 6,
        maxDelayMs: 300,
        clock: reloj,
      }),
    ).rejects.toThrow();

    expect(reloj.dormidas).toEqual([100, 200, 300, 300, 300]);
  });

  // Agregado por Iván Bazán: sin jitter, N clientes que fallan juntos reintentan juntos y el
  // backoff los mantiene sincronizados en oleadas. Se verifica que la espera efectiva salga de
  // `random`, no del tope pelado.
  it('aplica jitter sobre el tope, no espera el tope pelado', async () => {
    const reloj = crearRelojFalso();
    const tarea = jest.fn().mockRejectedValue(new Error('503'));

    await expect(
      retry(tarea, {
        ...opcionesBase,
        maxAttempts: 3,
        random: () => 0.5,
        clock: reloj,
      }),
    ).rejects.toThrow();

    // La mitad de 100 y de 200.
    expect(reloj.dormidas).toEqual([50, 100]);
  });

  // Agregado por Iván Bazán: reintentar un 4xx determinista gasta presupuesto del rate limit en una
  // respuesta que no va a cambiar — y contra este mock ese gasto es irreversible.
  it('NO reintenta un error permanente: falla al primer intento', async () => {
    const reloj = crearRelojFalso();
    const tarea = jest.fn().mockRejectedValue(new Error('400'));

    await expect(
      retry(tarea, {
        ...opcionesBase,
        isRetryable: () => false,
        clock: reloj,
      }),
    ).rejects.toThrow('400');

    expect(tarea).toHaveBeenCalledTimes(1);
    expect(reloj.dormidas).toEqual([]);
  });

  it('respeta maxAttempts y propaga el último error', async () => {
    const reloj = crearRelojFalso();
    const tarea = jest.fn().mockRejectedValue(new Error('ultimo'));

    await expect(
      retry(tarea, { ...opcionesBase, maxAttempts: 2, clock: reloj }),
    ).rejects.toThrow('ultimo');

    expect(tarea).toHaveBeenCalledTimes(2);
  });

  it('notifica cada reintento para poder observarlos', async () => {
    const reloj = crearRelojFalso();
    const onRetry = jest.fn();
    const tarea = jest
      .fn()
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValue('ok');

    await retry(tarea, { ...opcionesBase, clock: reloj, onRetry });

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(1, 100, expect.any(Error));
  });
});

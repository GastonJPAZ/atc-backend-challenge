import { isRetryable, retry, RetryOptions } from './retry';

describe('retry', () => {
  let slept: number[];
  let options: RetryOptions;

  beforeEach(() => {
    slept = [];
    options = {
      attempts: 3,
      baseDelayMs: 100,
      rateLimitDelayMs: 1000,
      sleep: async (ms) => {
        slept.push(ms);
      },
    };
  });

  it('no reintenta si sale bien a la primera', async () => {
    const fn = jest.fn().mockResolvedValue('ok');

    await expect(retry(fn, options)).resolves.toBe('ok');

    expect(fn).toHaveBeenCalledTimes(1);
    expect(slept).toEqual([]);
  });

  it('reintenta ante un 429 y devuelve el resultado del intento exitoso', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(httpError(429))
      .mockResolvedValue('ok');

    await expect(retry(fn, options)).resolves.toBe('ok');

    expect(fn).toHaveBeenCalledTimes(2);
    expect(slept).toHaveLength(1);
  });

  it('espera más ante un 429 que ante un 500', async () => {
    await retry(
      jest.fn().mockRejectedValueOnce(httpError(500)).mockResolvedValue('ok'),
      options,
    );
    const [delay500] = slept;

    slept = [];
    await retry(
      jest.fn().mockRejectedValueOnce(httpError(429)).mockResolvedValue('ok'),
      options,
    );
    const [delay429] = slept;

    expect(delay429).toBeGreaterThan(delay500);
  });

  it('aumenta la espera en cada intento', async () => {
    const fn = jest.fn().mockRejectedValue(httpError(500));

    await expect(retry(fn, options)).rejects.toBeDefined();

    expect(slept).toHaveLength(2);
    expect(slept[1]).toBeGreaterThan(slept[0]);
  });

  it('reintenta errores de red sin respuesta', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValue('ok');

    await expect(retry(fn, options)).resolves.toBe('ok');

    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('no reintenta un 404: volver a pedir lo mismo gasta cuota al pedo', async () => {
    const fn = jest.fn().mockRejectedValue(httpError(404));

    await expect(retry(fn, options)).rejects.toBeDefined();

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('se rinde después de agotar los intentos y propaga el error', async () => {
    const fn = jest.fn().mockRejectedValue(httpError(429));

    await expect(retry(fn, options)).rejects.toMatchObject({
      response: { status: 429 },
    });

    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe('isRetryable', () => {
  it.each([429, 500, 502, 503])('reintenta el %i', (status) => {
    expect(isRetryable(httpError(status))).toBe(true);
  });

  it.each([400, 404, 422])('no reintenta el %i', (status) => {
    expect(isRetryable(httpError(status))).toBe(false);
  });

  it('reintenta si no hay respuesta', () => {
    expect(isRetryable(new Error('timeout'))).toBe(true);
  });
});

function httpError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), {
    response: { status },
  });
}

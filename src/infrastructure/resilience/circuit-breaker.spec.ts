import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';

describe('CircuitBreaker', () => {
  let clock: number;
  let breaker: CircuitBreaker;

  const fail = () => Promise.reject(new Error('la mock está caída'));
  const ok = () => Promise.resolve('ok');

  beforeEach(() => {
    clock = 0;
    breaker = new CircuitBreaker('la mock', {
      failureThreshold: 3,
      openMs: 15_000,
      now: () => clock,
    });
  });

  async function failTimes(times: number) {
    for (let i = 0; i < times; i++) {
      await breaker.execute(fail).catch(() => undefined);
    }
  }

  it('deja pasar todo mientras no se llegue al umbral', async () => {
    await failTimes(2);

    expect(breaker.state).toBe('closed');
    await expect(breaker.execute(ok)).resolves.toBe('ok');
  });

  it('abre el circuito al llegar al umbral de fallas', async () => {
    await failTimes(3);

    expect(breaker.state).toBe('open');
  });

  it('con el circuito abierto falla al instante, sin llamar al servicio', async () => {
    await failTimes(3);
    const fn = jest.fn();

    await expect(breaker.execute(fn)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(fn).not.toHaveBeenCalled();
  });

  it('pasa a half-open cuando se cumple la ventana de espera', async () => {
    await failTimes(3);

    clock += 15_000;

    expect(breaker.state).toBe('half-open');
  });

  it('vuelve a cerrarse si la prueba en half-open sale bien', async () => {
    await failTimes(3);
    clock += 15_000;

    await expect(breaker.execute(ok)).resolves.toBe('ok');

    expect(breaker.state).toBe('closed');
  });

  it('vuelve a abrirse si la prueba en half-open falla', async () => {
    await failTimes(3);
    clock += 15_000;

    await breaker.execute(fail).catch(() => undefined);

    expect(breaker.state).toBe('open');
  });

  it('no abre el circuito por errores que no son del servicio', async () => {
    const rateLimited = new CircuitBreaker('la mock', {
      failureThreshold: 3,
      openMs: 15_000,
      now: () => clock,
      isServiceFailure: (err) => (err as Error).name !== 'RateLimitExceeded',
    });
    const quotaError = Object.assign(new Error('sin cuota'), {
      name: 'RateLimitExceeded',
    });

    for (let i = 0; i < 5; i++) {
      await rateLimited.execute(() => Promise.reject(quotaError)).catch(noop);
    }

    expect(rateLimited.state).toBe('closed');
  });

  it('una racha de éxitos limpia las fallas previas', async () => {
    await failTimes(2);

    await breaker.execute(ok);
    await failTimes(2);

    expect(breaker.state).toBe('closed');
  });
});

function noop() {
  return undefined;
}

import { RateLimiter, RateLimitExceededError } from './rate-limiter';

describe('RateLimiter', () => {
  let clock: number;
  let slept: number[];

  const build = (limit: number, maxWaitMs = 20_000) =>
    new RateLimiter({
      limit,
      windowMs: 60_000,
      maxWaitMs,
      now: () => clock,
      sleep: async (ms) => {
        slept.push(ms);
        clock += ms;
      },
    });

  beforeEach(() => {
    clock = 0;
    slept = [];
  });

  it('deja pasar sin esperar mientras haya cuota', async () => {
    const limiter = build(3);

    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();

    expect(slept).toEqual([]);
  });

  it('hace esperar cuando se agota la cuota', async () => {
    const limiter = build(2, 90_000);
    await limiter.acquire();
    await limiter.acquire();

    await limiter.acquire();

    expect(slept).toHaveLength(1);
    expect(clock).toBe(60_000);
  });

  it('libera cuota a medida que la ventana se desliza', async () => {
    const limiter = build(2, 60_000);
    await limiter.acquire();
    clock += 30_000;
    await limiter.acquire();

    await limiter.acquire();

    // Espera lo que le falta a la primera para salir de la ventana, no un
    // minuto entero.
    expect(slept).toEqual([30_000]);
  });

  it('se rinde si la espera supera el tope', async () => {
    const limiter = build(1, 5_000);
    await limiter.acquire();

    await expect(limiter.acquire()).rejects.toBeInstanceOf(
      RateLimitExceededError,
    );
  });

  describe('prioridades', () => {
    const buildWithRatio = (limit: number, backgroundRatio: number) =>
      new RateLimiter({
        limit,
        windowMs: 60_000,
        maxWaitMs: 90_000,
        backgroundRatio,
        now: () => clock,
        sleep: async (ms) => {
          slept.push(ms);
          clock += ms;
        },
      });

    it('el trabajo de fondo se frena antes que el tráfico de usuario', async () => {
      const limiter = buildWithRatio(10, 0.5);

      // El de fondo puede usar 5 de los 10.
      for (let i = 0; i < 5; i++) {
        await limiter.acquire('background');
      }
      expect(slept).toEqual([]);

      await limiter.acquire('background');
      expect(slept).toHaveLength(1);
    });

    it('el usuario sigue pasando con la cuota que dejó libre el fondo', async () => {
      const limiter = buildWithRatio(10, 0.5);
      for (let i = 0; i < 5; i++) {
        await limiter.acquire('background');
      }

      // Al usuario todavía le quedan 5 lugares, sin esperar.
      for (let i = 0; i < 5; i++) {
        await limiter.acquire('user');
      }

      expect(slept).toEqual([]);
    });

    it('el fondo espera lo justo, no un minuto entero', async () => {
      const limiter = buildWithRatio(10, 0.5);
      await limiter.acquire('background');
      clock += 20_000;
      for (let i = 0; i < 4; i++) {
        await limiter.acquire('background');
      }

      await limiter.acquire('background');

      // Alcanza con que venza la primera, no la más nueva.
      expect(slept).toEqual([40_000]);
    });

    it('sin ratio configurado, el fondo usa todo el presupuesto', async () => {
      const limiter = build(3, 90_000);

      await limiter.acquire('background');
      await limiter.acquire('background');
      await limiter.acquire('background');

      expect(slept).toEqual([]);
    });
  });

  it('no espera de más: si entra justo en el tope, pasa', async () => {
    const limiter = build(1, 60_000);
    await limiter.acquire();

    await expect(limiter.acquire()).resolves.toBeUndefined();
  });
});

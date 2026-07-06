import { RateLimiter } from './rate-limiter';

describe('RateLimiter', () => {
  it('no espera en la primera llamada', async () => {
    const waits: number[] = [];
    const limiter = new RateLimiter(1000, async (ms) => {
      waits.push(ms);
    });

    await limiter.acquire(0);

    expect(waits).toEqual([]);
  });

  it('espaciar las llamadas por al menos el gap configurado', async () => {
    const waits: number[] = [];
    const limiter = new RateLimiter(1000, async (ms) => {
      waits.push(ms);
    });

    // Tres llamadas "en el mismo instante" (now = 0): la 1ª no espera, la 2ª
    // espera un gap, la 3ª espera dos gaps.
    await limiter.acquire(0);
    await limiter.acquire(0);
    await limiter.acquire(0);

    expect(waits).toEqual([1000, 2000]);
  });
});

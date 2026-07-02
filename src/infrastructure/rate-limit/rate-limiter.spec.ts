import { SlidingWindowRateLimiter } from './rate-limiter';

const flush = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
};

describe('SlidingWindowRateLimiter', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('grants immediately up to the limit within the window', async () => {
    const limiter = new SlidingWindowRateLimiter(3, 60_000);

    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();
  });

  it('never grants more than the limit inside one window', async () => {
    const limiter = new SlidingWindowRateLimiter(2, 60_000);
    await limiter.acquire();
    await limiter.acquire();

    let granted = false;
    const pending = limiter.acquire().then(() => {
      granted = true;
    });

    jest.advanceTimersByTime(59_000);
    await flush();
    expect(granted).toBe(false);

    jest.advanceTimersByTime(1_001);
    await pending;
    expect(granted).toBe(true);
  });

  it('serves high priority before low priority', async () => {
    const limiter = new SlidingWindowRateLimiter(1, 1_000, 5);
    await limiter.acquire();

    const order: string[] = [];
    const low = limiter.acquire('low').then(() => order.push('low'));
    const high = limiter.acquire('high').then(() => order.push('high'));

    jest.advanceTimersByTime(1_001);
    await flush();
    jest.advanceTimersByTime(1_001);
    await Promise.all([low, high]);

    expect(order).toEqual(['high', 'low']);
  });

  it('does not starve low priority under sustained high-priority load', async () => {
    const limiter = new SlidingWindowRateLimiter(1, 1_000, 1);
    await limiter.acquire();

    const order: string[] = [];
    const h1 = limiter.acquire('high').then(() => order.push('h1'));
    const h2 = limiter.acquire('high').then(() => order.push('h2'));
    const low = limiter.acquire('low').then(() => order.push('low'));

    jest.advanceTimersByTime(1_001);
    await flush();
    jest.advanceTimersByTime(1_001);
    await flush();
    jest.advanceTimersByTime(1_001);
    await Promise.all([h1, h2, low]);

    expect(order).toEqual(['h1', 'low', 'h2']);
  });

  it('rejects an acquire that waits longer than its timeout', async () => {
    const limiter = new SlidingWindowRateLimiter(1, 60_000);
    await limiter.acquire();

    const pending = limiter.acquire('high', 1_000);
    const assertion = expect(pending).rejects.toThrow('acquire timed out');

    jest.advanceTimersByTime(1_001);
    await assertion;
  });
});

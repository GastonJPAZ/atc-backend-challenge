import { SlidingWindowRateLimiter } from './rate-limiter';

const flushMicrotasks = async () => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
};

describe('SlidingWindowRateLimiter', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('allows up to the limit immediately and queues the rest', async () => {
    const limiter = new SlidingWindowRateLimiter(2, 60_000);
    const resolved: string[] = [];

    void limiter.acquire().then(() => resolved.push('a'));
    void limiter.acquire().then(() => resolved.push('b'));
    void limiter.acquire().then(() => resolved.push('c'));
    await flushMicrotasks();

    expect(resolved).toEqual(['a', 'b']);
    expect(limiter.pending).toBe(1);

    jest.advanceTimersByTime(60_100);
    await flushMicrotasks();

    expect(resolved).toEqual(['a', 'b', 'c']);
    limiter.destroy();
  });

  it('serves high priority requests before queued low priority ones', async () => {
    const limiter = new SlidingWindowRateLimiter(1, 60_000);
    const resolved: string[] = [];

    void limiter.acquire('high').then(() => resolved.push('first'));
    await flushMicrotasks();
    void limiter.acquire('low').then(() => resolved.push('background'));
    void limiter.acquire('high').then(() => resolved.push('user'));
    await flushMicrotasks();

    expect(resolved).toEqual(['first']);

    jest.advanceTimersByTime(60_100);
    await flushMicrotasks();
    expect(resolved).toEqual(['first', 'user']);

    jest.advanceTimersByTime(60_100);
    await flushMicrotasks();
    expect(resolved).toEqual(['first', 'user', 'background']);
    limiter.destroy();
  });

  it('never exceeds the limit within a sliding window', async () => {
    const limiter = new SlidingWindowRateLimiter(3, 60_000);
    let granted = 0;

    for (let i = 0; i < 10; i++) {
      void limiter.acquire().then(() => granted++);
    }
    await flushMicrotasks();
    expect(granted).toBe(3);

    jest.advanceTimersByTime(60_100);
    await flushMicrotasks();
    expect(granted).toBe(6);
    limiter.destroy();
  });
});

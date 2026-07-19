import { CircuitOpenError } from '../../domain/errors/circuit-open.error';
import { MetricsService } from '../metrics/metrics.service';
import { InMemoryCircuitBreaker } from './in-memory-circuit-breaker';

describe('InMemoryCircuitBreaker', () => {
  let now: number;

  beforeEach(() => {
    now = new Date('2026-07-18').getTime();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => jest.restoreAllMocks());

  it('opens after five failures and does not execute the next request', async () => {
    const breaker = new InMemoryCircuitBreaker(new MetricsService());
    const failingRequest = jest.fn().mockRejectedValue(new Error('mock down'));

    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(breaker.execute(failingRequest)).rejects.toThrow(
        'mock down',
      );
    }

    expect(breaker.getState()).toBe('OPEN');
    await expect(breaker.execute(failingRequest)).rejects.toBeInstanceOf(
      CircuitOpenError,
    );
    expect(failingRequest).toHaveBeenCalledTimes(5);
  });

  it('transitions to half open after thirty seconds', async () => {
    const breaker = await openCircuit();

    now += 30_000;

    expect(breaker.getState()).toBe('HALF_OPEN');
  });

  it('returns to closed when the half-open probe succeeds', async () => {
    const breaker = await openCircuit();
    now += 30_000;

    await expect(breaker.execute(async () => 'recovered')).resolves.toBe(
      'recovered',
    );

    expect(breaker.getState()).toBe('CLOSED');
    expect(breaker.getStats().failures).toBe(0);
  });
});

async function openCircuit(): Promise<InMemoryCircuitBreaker> {
  const breaker = new InMemoryCircuitBreaker(new MetricsService());
  for (let attempt = 0; attempt < 5; attempt++) {
    await breaker
      .execute(async () => {
        throw new Error('mock down');
      })
      .catch(() => undefined);
  }
  return breaker;
}

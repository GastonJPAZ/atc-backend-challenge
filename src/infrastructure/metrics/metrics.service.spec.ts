import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  it('increments cache hits', () => {
    const metrics = new MetricsService();

    metrics.recordCacheHit();

    expect(metrics.getMetrics().cache).toEqual({
      hits: 1,
      misses: 0,
      hitRate: '100%',
      staleServed: 0,
    });
  });

  it('increments cache misses', () => {
    const metrics = new MetricsService();

    metrics.recordCacheMiss();

    expect(metrics.getMetrics().cache).toEqual({
      hits: 0,
      misses: 1,
      hitRate: '0%',
      staleServed: 0,
    });
  });

  it('keeps only the latest fifty activity entries', () => {
    const metrics = new MetricsService();

    for (let index = 0; index < 55; index++) {
      metrics.log('event_received', `event-${index}`);
    }

    expect(metrics.getLog()).toHaveLength(50);
    expect(metrics.getLog()[0].detail).toBe('event-5');
    expect(metrics.getLog()[49].detail).toBe('event-54');
  });
});

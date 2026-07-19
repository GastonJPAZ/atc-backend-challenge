import { InMemoryRequestDeduplicator } from './in-memory-request-deduplicator';
import { MetricsService } from '../metrics/metrics.service';

describe('InMemoryRequestDeduplicator', () => {
  it('executes fn once for two concurrent calls with the same key', async () => {
    const deduplicator = new InMemoryRequestDeduplicator(new MetricsService());
    let resolve: (value: number) => void;
    const fn = jest.fn(
      () =>
        new Promise<number>((done) => {
          resolve = done;
        }),
    );

    const first = deduplicator.deduplicate('search:place:2022-08-25', fn);
    const second = deduplicator.deduplicate('search:place:2022-08-25', fn);
    await Promise.resolve();

    expect(fn).toHaveBeenCalledTimes(1);
    resolve!(42);
    await expect(Promise.all([first, second])).resolves.toEqual([42, 42]);
  });
});

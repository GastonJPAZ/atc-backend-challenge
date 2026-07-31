import { ConfigService } from '@nestjs/config';

import { UpstreamRequestLimiter } from './upstream-request-limiter';

describe('UpstreamRequestLimiter', () => {
  it('does not exceed the configured HTTP concurrency', async () => {
    const limiter = new UpstreamRequestLimiter(
      new ConfigService({
        ATC_REQUESTS_PER_MINUTE: 100,
        ATC_MAX_CONCURRENT_REQUESTS: 2,
      }),
    );
    let active = 0;
    let maximumActive = 0;
    const releases: Array<() => void> = [];
    const operation = () =>
      new Promise<number>((resolve) => {
        active++;
        maximumActive = Math.max(maximumActive, active);
        releases.push(() => {
          active--;
          resolve(active);
        });
      });

    const requests = [
      limiter.schedule(operation),
      limiter.schedule(operation),
      limiter.schedule(operation),
    ];
    expect(maximumActive).toBe(2);

    releases.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(releases).toHaveLength(2);
    while (releases.length) {
      releases.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    }

    await expect(Promise.all(requests)).resolves.toHaveLength(3);
    expect(maximumActive).toBe(2);
  });
});

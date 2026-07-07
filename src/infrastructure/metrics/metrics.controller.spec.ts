import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

describe('MetricsController', () => {
  it('exposes the registry in Prometheus text format', async () => {
    const metrics = new MetricsService();
    metrics.setRateLimiterQueueSize('high', 3);
    const controller = new MetricsController(metrics);

    const body = await controller.getMetrics();

    expect(body).toContain('rate_limiter_queue_size{priority="high"} 3');
  });
});

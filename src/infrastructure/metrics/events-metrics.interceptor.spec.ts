import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';

import { EventsMetricsInterceptor } from './events-metrics.interceptor';
import { MetricsService } from './metrics.service';

describe('EventsMetricsInterceptor', () => {
  it('records the received event and continues the request', async () => {
    const metrics = new MetricsService();
    const interceptor = new EventsMetricsInterceptor(metrics);
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ body: { type: 'club_updated' } }),
      }),
    } as unknown as ExecutionContext;
    const next = { handle: () => of('ok') } as CallHandler;

    await expect(
      lastValueFrom(interceptor.intercept(context, next)),
    ).resolves.toBe('ok');
    expect(metrics.getLog()).toEqual([
      expect.objectContaining({
        type: 'event_received',
        detail: 'club_updated',
      }),
    ]);
  });
});

import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';

import { MetricsService } from './metrics.service';

@Injectable()
export class EventsMetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{
      body?: { type?: string };
    }>();
    const eventType = request.body?.type;
    if (eventType) this.metrics.log('event_received', eventType);
    return next.handle();
  }
}

import { Controller, Get, Inject } from '@nestjs/common';

import {
  CIRCUIT_BREAKER,
  CircuitBreaker,
} from '../../domain/ports/circuit-breaker';
import { MetricsService } from '../metrics/metrics.service';

@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    @Inject(CIRCUIT_BREAKER) private readonly circuitBreaker: CircuitBreaker,
  ) {}

  @Get()
  getMetrics() {
    this.circuitBreaker.getStats();
    return this.metrics.getMetrics();
  }

  @Get('log')
  getLog() {
    return this.metrics.getLog();
  }
}

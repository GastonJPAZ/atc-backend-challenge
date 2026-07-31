import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface QueuedRequest {
  operation: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

/**
 * Process-local sliding-window limiter. The cache absorbs normal traffic; this
 * limiter protects the upstream during cold starts and bursts of unique dates.
 */
@Injectable()
export class UpstreamRequestLimiter {
  private readonly maxRequests: number;
  private readonly maxConcurrent: number;
  private readonly windowMs: number;
  private readonly startedAt: number[] = [];
  private readonly queue: QueuedRequest[] = [];
  private active = 0;
  private wakeUpTimer?: NodeJS.Timeout;

  constructor(config: ConfigService) {
    this.maxRequests = this.positiveInteger(
      config.get('ATC_REQUESTS_PER_MINUTE'),
      55,
    );
    this.maxConcurrent = this.positiveInteger(
      config.get('ATC_MAX_CONCURRENT_REQUESTS'),
      10,
    );
    this.windowMs = this.positiveInteger(
      config.get('ATC_RATE_LIMIT_WINDOW_MS'),
      60_000,
    );
  }

  schedule<T>(operation: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        operation,
        resolve: (value) => resolve(value as T),
        reject,
      });
      this.drain();
    });
  }

  private drain(): void {
    if (this.wakeUpTimer) {
      clearTimeout(this.wakeUpTimer);
      this.wakeUpTimer = undefined;
    }

    const now = Date.now();
    while (this.startedAt.length && this.startedAt[0] <= now - this.windowMs) {
      this.startedAt.shift();
    }

    while (
      this.queue.length &&
      this.active < this.maxConcurrent &&
      this.startedAt.length < this.maxRequests
    ) {
      const request = this.queue.shift() as QueuedRequest;
      this.startedAt.push(Date.now());
      this.active++;

      request
        .operation()
        .then(request.resolve, request.reject)
        .finally(() => {
          this.active--;
          this.drain();
        });
    }

    if (this.queue.length && this.startedAt.length >= this.maxRequests) {
      const delay = Math.max(1, this.startedAt[0] + this.windowMs - Date.now());
      this.wakeUpTimer = setTimeout(() => this.drain(), delay);
    }
  }

  private positiveInteger(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }
}

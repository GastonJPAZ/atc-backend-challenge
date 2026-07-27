import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { RequestPriority } from '../../domain/ports/request-priority';

interface Job<T = unknown> {
  key: string;
  priority: RequestPriority;
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
  attempts: number;
}

const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 1_000;
const RATE_LIMITED_RETRY_DELAY_MS = 15_000;

@Injectable()
export class RequestScheduler {
  private readonly logger = new Logger(RequestScheduler.name);
  private readonly limit: number;
  private readonly queues: Job[][] = [[], [], []];
  private readonly pending = new Map<string, Promise<unknown>>();
  private requestTimestamps: number[] = [];
  private pumpTimer?: NodeJS.Timeout;

  constructor(config: ConfigService) {
    this.limit = parseInt(config.get('ATC_REQUESTS_PER_MINUTE', '55'), 10);
  }

  schedule<T>(
    key: string,
    priority: RequestPriority,
    run: () => Promise<T>,
  ): Promise<T> {
    const inFlight = this.pending.get(key);
    if (inFlight) {
      this.raisePriorityIfQueued(key, priority);
      return inFlight as Promise<T>;
    }

    const promise = new Promise<T>((resolve, reject) => {
      this.queues[priority].push({
        key,
        priority,
        run,
        resolve: resolve as (value: unknown) => void,
        reject,
        attempts: 0,
      });
    });
    this.pending.set(key, promise);
    promise.catch(() => undefined).finally(() => this.pending.delete(key));
    this.pump();
    return promise;
  }

  usedBudget(now = Date.now()): number {
    this.requestTimestamps = this.requestTimestamps.filter(
      (ts) => now - ts < WINDOW_MS,
    );
    return this.requestTimestamps.length;
  }

  private raisePriorityIfQueued(key: string, priority: RequestPriority): void {
    for (let current = priority + 1; current < this.queues.length; current++) {
      const index = this.queues[current].findIndex((job) => job.key === key);
      if (index >= 0) {
        const [job] = this.queues[current].splice(index, 1);
        job.priority = priority;
        this.queues[priority].push(job);
        return;
      }
    }
  }

  private nextJob(): Job | undefined {
    for (const queue of this.queues) {
      if (queue.length > 0) {
        return queue.shift();
      }
    }
    return undefined;
  }

  private hasQueuedJobs(): boolean {
    return this.queues.some((queue) => queue.length > 0);
  }

  private pump(): void {
    const now = Date.now();
    while (this.hasQueuedJobs() && this.usedBudget(now) < this.limit) {
      const job = this.nextJob();
      if (!job) {
        return;
      }
      this.requestTimestamps.push(now);
      this.execute(job);
    }
    this.scheduleNextPump();
  }

  private scheduleNextPump(): void {
    if (!this.hasQueuedJobs() || this.pumpTimer) {
      return;
    }
    const oldest = this.requestTimestamps[0];
    const delay = oldest ? Math.max(oldest + WINDOW_MS - Date.now(), 50) : 50;
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = undefined;
      this.pump();
    }, delay);
    this.pumpTimer.unref?.();
  }

  private execute(job: Job): void {
    job.attempts++;
    job
      .run()
      .then(job.resolve)
      .catch((error) => this.handleFailure(job, error))
      .finally(() => this.pump());
  }

  private handleFailure(job: Job, error: unknown): void {
    if (job.attempts >= MAX_ATTEMPTS || !this.isRetryable(error)) {
      job.reject(error);
      return;
    }
    const delay = this.isRateLimited(error)
      ? RATE_LIMITED_RETRY_DELAY_MS
      : RETRY_BASE_DELAY_MS * job.attempts;
    this.logger.warn(
      `Request ${job.key} failed (attempt ${job.attempts}), retrying in ${delay}ms`,
    );
    const timer = setTimeout(() => {
      this.queues[job.priority].push(job);
      this.pump();
    }, delay);
    timer.unref?.();
  }

  private isRetryable(error: unknown): boolean {
    const status = this.statusOf(error);
    return status === undefined || status === 429 || status >= 500;
  }

  private isRateLimited(error: unknown): boolean {
    return this.statusOf(error) === 429;
  }

  private statusOf(error: unknown): number | undefined {
    return (error as { response?: { status?: number } })?.response?.status;
  }
}

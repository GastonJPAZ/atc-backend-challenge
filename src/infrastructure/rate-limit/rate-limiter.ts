export type Priority = 'high' | 'low';

interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class SlidingWindowRateLimiter {
  private readonly timestamps: number[] = [];
  private readonly highQueue: Waiter[] = [];
  private readonly lowQueue: Waiter[] = [];
  private consecutiveHigh = 0;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly highBurst: number = limit,
  ) {}

  acquire(priority: Priority = 'high', timeoutMs?: number): Promise<void> {
    this.prune();
    const hasWaiters = this.highQueue.length > 0 || this.lowQueue.length > 0;
    if (this.timestamps.length < this.limit && !hasWaiters) {
      this.timestamps.push(Date.now());
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { resolve, reject, timer: null };
      if (timeoutMs && timeoutMs > 0) {
        waiter.timer = setTimeout(() => {
          this.remove(waiter);
          reject(new Error('rate limiter acquire timed out'));
        }, timeoutMs);
      }
      (priority === 'high' ? this.highQueue : this.lowQueue).push(waiter);
      this.ensureDrainTimer();
    });
  }

  private prune(): void {
    const threshold = Date.now() - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] <= threshold) {
      this.timestamps.shift();
    }
  }

  private remove(waiter: Waiter): void {
    for (const queue of [this.highQueue, this.lowQueue]) {
      const index = queue.indexOf(waiter);
      if (index !== -1) {
        queue.splice(index, 1);
        return;
      }
    }
  }

  private drain(): void {
    this.prune();
    while (
      this.timestamps.length < this.limit &&
      (this.highQueue.length > 0 || this.lowQueue.length > 0)
    ) {
      const preferLow =
        this.lowQueue.length > 0 &&
        (this.highQueue.length === 0 || this.consecutiveHigh >= this.highBurst);
      const waiter = preferLow
        ? (this.lowQueue.shift() as Waiter)
        : (this.highQueue.shift() as Waiter);
      this.consecutiveHigh = preferLow ? 0 : this.consecutiveHigh + 1;
      if (waiter.timer) {
        clearTimeout(waiter.timer);
      }
      this.timestamps.push(Date.now());
      waiter.resolve();
    }
  }

  private ensureDrainTimer(): void {
    if (this.drainTimer) {
      return;
    }
    this.prune();
    const full = this.timestamps.length >= this.limit && this.timestamps.length > 0;
    const waitMs = full
      ? Math.max(1, this.timestamps[0] + this.windowMs - Date.now() + 1)
      : 1;
    this.drainTimer = setTimeout(() => {
      this.drainTimer = null;
      this.drain();
      if (this.highQueue.length > 0 || this.lowQueue.length > 0) {
        this.ensureDrainTimer();
      }
    }, waitMs);
  }
}

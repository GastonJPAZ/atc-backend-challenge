type Priority = 'high' | 'low';

interface Waiter {
  resolve: () => void;
}

export class SlidingWindowRateLimiter {
  private timestamps: number[] = [];
  private highQueue: Waiter[] = [];
  private lowQueue: Waiter[] = [];
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number = 60_000,
  ) {}

  acquire(priority: Priority = 'high'): Promise<void> {
    return new Promise<void>((resolve) => {
      const queue = priority === 'high' ? this.highQueue : this.lowQueue;
      queue.push({ resolve });
      this.drain();
    });
  }

  run<T>(fn: () => Promise<T>, priority: Priority = 'high'): Promise<T> {
    return this.acquire(priority).then(fn);
  }

  get pending(): number {
    return this.highQueue.length + this.lowQueue.length;
  }

  get pendingHigh(): number {
    return this.highQueue.length;
  }

  get pendingLow(): number {
    return this.lowQueue.length;
  }

  destroy(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private drain(): void {
    const now = Date.now();
    this.pruneExpiredTimestamps(now);
    this.grantAvailableSlots(now);
    this.scheduleNextDrainIfNeeded(now);
  }

  private pruneExpiredTimestamps(now: number): void {
    this.timestamps = this.timestamps.filter((t) => t > now - this.windowMs);
  }

  private grantAvailableSlots(now: number): void {
    while (this.hasCapacity() && this.hasWaiters()) {
      const waiter = this.nextWaiter();
      if (!waiter) {
        break;
      }
      this.timestamps.push(now);
      waiter.resolve();
    }
  }

  private hasCapacity(): boolean {
    return this.timestamps.length < this.maxRequests;
  }

  private hasWaiters(): boolean {
    return this.highQueue.length > 0 || this.lowQueue.length > 0;
  }

  private nextWaiter(): Waiter | undefined {
    // Los requests `high` siempre se atienden antes que los `low`.
    return this.highQueue.shift() ?? this.lowQueue.shift();
  }

  private scheduleNextDrainIfNeeded(now: number): void {
    if (this.hasWaiters()) {
      this.scheduleDrain(now);
    }
  }

  private scheduleDrain(now: number): void {
    if (this.timer) {
      return;
    }
    const minimumDelay = 50; // ms
    const oldest = this.timestamps[0];
    const delay = Math.max(oldest + this.windowMs - now, minimumDelay);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.drain();
    }, delay);
    // No mantener vivo el proceso solo por la cola del limiter
    this.timer.unref?.();
  }
}

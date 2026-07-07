export class CircuitOpenError extends Error {
  constructor() {
    super('Circuit breaker is open: upstream API is unavailable');
    this.name = 'CircuitOpenError';
  }
}

type State = 'closed' | 'open' | 'half-open';

export class CircuitBreaker {
  private state: State = 'closed';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private probeInFlight = false;

  constructor(
    private readonly failureThreshold: number = 5,
    private readonly resetTimeoutMs: number = 30_000,
  ) {}

  get currentState(): State {
    return this.state;
  }

  tryAcquire(): boolean {
    if (this.state === 'closed') {
      return true;
    }
    if (this.state === 'open') {
      if (Date.now() - this.openedAt >= this.resetTimeoutMs) {
        this.state = 'half-open';
        this.probeInFlight = true;
        return true;
      }
      return false;
    }

    if (!this.probeInFlight) {
      this.probeInFlight = true;
      return true;
    }
    return false;
  }

  onSuccess(): void {
    this.consecutiveFailures = 0;
    this.probeInFlight = false;
    this.state = 'closed';
  }

  onFailure(): void {
    this.consecutiveFailures++;
    this.probeInFlight = false;
    if (
      this.state === 'half-open' ||
      this.consecutiveFailures >= this.failureThreshold
    ) {
      this.state = 'open';
      this.openedAt = Date.now();
    }
  }
}

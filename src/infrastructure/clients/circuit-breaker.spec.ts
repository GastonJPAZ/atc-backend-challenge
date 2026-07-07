import { CircuitBreaker } from './circuit-breaker';

describe('CircuitBreaker', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stays closed while failures are below the threshold', () => {
    const breaker = new CircuitBreaker(3, 30_000);

    breaker.onFailure();
    breaker.onFailure();

    expect(breaker.currentState).toBe('closed');
    expect(breaker.tryAcquire()).toBe(true);
  });

  it('opens after consecutive failures and fails fast', () => {
    const breaker = new CircuitBreaker(3, 30_000);

    breaker.onFailure();
    breaker.onFailure();
    breaker.onFailure();

    expect(breaker.currentState).toBe('open');
    expect(breaker.tryAcquire()).toBe(false);
  });

  it('a success resets the consecutive failure count', () => {
    const breaker = new CircuitBreaker(3, 30_000);

    breaker.onFailure();
    breaker.onFailure();
    breaker.onSuccess();
    breaker.onFailure();
    breaker.onFailure();

    expect(breaker.currentState).toBe('closed');
  });

  it('half-opens after the cooldown and allows a single probe', () => {
    const breaker = new CircuitBreaker(1, 30_000);
    breaker.onFailure();
    expect(breaker.tryAcquire()).toBe(false);

    jest.advanceTimersByTime(30_001);

    expect(breaker.tryAcquire()).toBe(true); // la prueba pasa
    expect(breaker.tryAcquire()).toBe(false); // pero solo una a la vez
  });

  it('closes again when the probe succeeds', () => {
    const breaker = new CircuitBreaker(1, 30_000);
    breaker.onFailure();
    jest.advanceTimersByTime(30_001);
    breaker.tryAcquire();

    breaker.onSuccess();

    expect(breaker.currentState).toBe('closed');
  });

  it('re-opens when the probe fails', () => {
    const breaker = new CircuitBreaker(1, 30_000);
    breaker.onFailure();
    jest.advanceTimersByTime(30_001);
    breaker.tryAcquire();

    breaker.onFailure();

    expect(breaker.currentState).toBe('open');
    expect(breaker.tryAcquire()).toBe(false);
  });
});

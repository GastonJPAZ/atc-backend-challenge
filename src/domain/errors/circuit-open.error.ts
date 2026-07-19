export class CircuitOpenError extends Error {
  constructor() {
    super('AlquilaTuCancha circuit breaker is open');
    this.name = CircuitOpenError.name;
  }
}

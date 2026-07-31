// Agregado por Iván Bazán: error de dominio que envuelve cualquier fallo del upstream (timeout, red, 5xx)
// para que el AxiosError crudo no se filtre fuera de la capa de infraestructura.
export class AtcUpstreamError extends Error {
  constructor(
    readonly operation: string,
    readonly cause: unknown,
    readonly status?: number,
  ) {
    super(
      `Falló la llamada al upstream de Alquila Tu Cancha en ${operation}` +
        (status === undefined ? '' : ` (status ${status})`),
    );
    this.name = 'AtcUpstreamError';
    // Agregado por Iván Bazán: preserva el stack propio al extender Error con target ES5/ES2017
    Object.setPrototypeOf(this, AtcUpstreamError.prototype);
  }
}

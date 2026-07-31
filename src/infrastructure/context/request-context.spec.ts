import { RequestContext } from './request-context';

describe('RequestContext', () => {
  let context: RequestContext;

  beforeEach(() => {
    context = new RequestContext();
  });

  it('fuera de todo contexto asume tráfico de usuario', () => {
    expect(context.priority).toBe('user');
  });

  it('expone la prioridad adentro del contexto', async () => {
    await context.run('background', async () => {
      expect(context.priority).toBe('background');
    });

    expect(context.priority).toBe('user');
  });

  it('la prioridad sobrevive a los awaits', async () => {
    await context.run('background', async () => {
      await new Promise((resolve) => setImmediate(() => resolve(null)));
      expect(context.priority).toBe('background');
    });
  });

  it('devuelve el resultado junto con el estado', async () => {
    const { result, state } = await context.run('user', async () => 42);

    expect(result).toBe(42);
    expect(state).toEqual({ priority: 'user', stale: false, partial: false });
  });

  it('registra que se sirvieron datos viejos', async () => {
    const { state } = await context.run('user', async () => {
      context.reportStale();
    });

    expect(state.stale).toBe(true);
    expect(state.partial).toBe(false);
  });

  it('registra que la respuesta quedó incompleta', async () => {
    const { state } = await context.run('user', async () => {
      context.reportPartial();
    });

    expect(state.partial).toBe(true);
  });

  it('no mezcla el estado entre contextos concurrentes', async () => {
    const [degradado, sano] = await Promise.all([
      context.run('user', async () => {
        await new Promise((resolve) => setImmediate(() => resolve(null)));
        context.reportStale();
      }),
      context.run('user', async () => {
        await new Promise((resolve) => setImmediate(() => resolve(null)));
      }),
    ]);

    expect(degradado.state.stale).toBe(true);
    expect(sano.state.stale).toBe(false);
  });

  it('reportar fuera de un contexto no rompe nada', () => {
    expect(() => context.reportStale()).not.toThrow();
    expect(() => context.reportPartial()).not.toThrow();
  });
});

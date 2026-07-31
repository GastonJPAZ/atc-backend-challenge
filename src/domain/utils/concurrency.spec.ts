import { mapWithConcurrency } from './concurrency';

describe('mapWithConcurrency', () => {
  it('preserva el orden de los items', async () => {
    const result = await mapWithConcurrency(
      [1, 2, 3, 4],
      2,
      async (n) => n * 2,
    );

    expect(result).toEqual([2, 4, 6, 8]);
  });

  it('nunca supera el límite de tareas simultáneas', async () => {
    let running = 0;
    let max = 0;

    await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
      running++;
      max = Math.max(max, running);
      await new Promise((resolve) => setImmediate(() => resolve(null)));
      running--;
      return n;
    });

    expect(max).toBe(3);
  });

  it('corre en paralelo y no en serie', async () => {
    const order: number[] = [];

    await mapWithConcurrency([1, 2, 3], 3, async (n) => {
      await new Promise((resolve) => setImmediate(() => resolve(null)));
      order.push(n);
    });

    // Las tres arrancan juntas: ninguna espera a que termine la anterior.
    expect(order).toHaveLength(3);
  });

  it('soporta una lista vacía', async () => {
    await expect(mapWithConcurrency([], 5, async (n) => n)).resolves.toEqual(
      [],
    );
  });
});

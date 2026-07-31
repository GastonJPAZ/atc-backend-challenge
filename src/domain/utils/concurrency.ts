/**
 * Como `Promise.all(items.map(fn))` pero corriendo como mucho `limit` tareas
 * al mismo tiempo. Preserva el orden de `items` en el resultado.
 *
 * Se implementa a mano en vez de sumar una dependencia (p-limit) porque son
 * pocas líneas y evita atarse a una librería ESM-only.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);

  return results;
}

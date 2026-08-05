import { Semaphore } from './semaphore';

describe('Semaphore', () => {
  it('allows up to N concurrent executions', async () => {
    const semaphore = new Semaphore(3);
    let running = 0;
    let maxRunning = 0;

    const task = () =>
      semaphore.run(async () => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 10));
        running--;
      });

    await Promise.all([task(), task(), task(), task(), task()]);

    expect(maxRunning).toBeLessThanOrEqual(3);
  });

  it('executes queued tasks after a slot is released', async () => {
    const semaphore = new Semaphore(1);
    const order: number[] = [];

    await Promise.all([
      semaphore.run(async () => {
        await new Promise((r) => setTimeout(r, 10));
        order.push(1);
      }),
      semaphore.run(async () => {
        order.push(2);
      }),
    ]);

    expect(order).toEqual([1, 2]);
  });

  it('returns the resolved value of fn', async () => {
    const semaphore = new Semaphore(2);
    const result = await semaphore.run(async () => 42);
    expect(result).toBe(42);
  });

  it('releases the slot even when fn rejects', async () => {
    const semaphore = new Semaphore(1);

    await expect(
      semaphore.run(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    // Slot should be free — next run executes immediately
    const result = await semaphore.run(async () => 'ok');
    expect(result).toBe('ok');
  });
});

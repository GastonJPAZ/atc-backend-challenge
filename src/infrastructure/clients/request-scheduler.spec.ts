import { ConfigService } from '@nestjs/config';

import { RequestPriority } from '../../domain/ports/request-priority';
import { RequestScheduler } from './request-scheduler';

describe('RequestScheduler', () => {
  let scheduler: RequestScheduler;
  let executed: string[];

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    scheduler = new RequestScheduler(
      new ConfigService({ ATC_REQUESTS_PER_MINUTE: '2' }),
    );
    executed = [];
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const job = (id: string) => async () => {
    executed.push(id);
    return id;
  };

  const flushMicrotasks = async () => {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
  };

  it('runs requests immediately while under the budget', async () => {
    const results = Promise.all([
      scheduler.schedule('a', RequestPriority.USER, job('a')),
      scheduler.schedule('b', RequestPriority.USER, job('b')),
    ]);
    await flushMicrotasks();

    expect(executed).toEqual(['a', 'b']);
    await expect(results).resolves.toEqual(['a', 'b']);
  });

  it('queues requests over the budget and prioritizes user requests', async () => {
    scheduler.schedule('a', RequestPriority.USER, job('a'));
    scheduler.schedule('b', RequestPriority.USER, job('b'));
    scheduler.schedule(
      'background',
      RequestPriority.BACKGROUND,
      job('background'),
    );
    const user = scheduler.schedule('user', RequestPriority.USER, job('user'));
    await flushMicrotasks();

    expect(executed).toEqual(['a', 'b']);

    jest.advanceTimersByTime(61_000);
    await flushMicrotasks();
    await user;

    expect(executed.slice(0, 3)).toEqual(['a', 'b', 'user']);
  });

  it('coalesces concurrent requests with the same key', async () => {
    const first = scheduler.schedule('same', RequestPriority.USER, job('same'));
    const second = scheduler.schedule(
      'same',
      RequestPriority.USER,
      job('same'),
    );
    await flushMicrotasks();

    expect(executed).toEqual(['same']);
    await expect(Promise.all([first, second])).resolves.toEqual([
      'same',
      'same',
    ]);
  });

  it('retries transient failures', async () => {
    let attempts = 0;
    const flaky = async () => {
      attempts++;
      if (attempts < 2) {
        throw new Error('network down');
      }
      return 'ok';
    };

    const result = scheduler.schedule('flaky', RequestPriority.USER, flaky);
    result.catch(() => undefined);
    await flushMicrotasks();
    jest.advanceTimersByTime(2_000);
    await flushMicrotasks();

    await expect(result).resolves.toEqual('ok');
    expect(attempts).toEqual(2);
  });

  it('does not retry client errors', async () => {
    const notFound = async () => {
      throw { response: { status: 404 } };
    };

    const result = scheduler.schedule(
      'missing',
      RequestPriority.USER,
      notFound,
    );
    result.catch(() => undefined);
    await flushMicrotasks();

    await expect(result).rejects.toEqual({ response: { status: 404 } });
  });
});

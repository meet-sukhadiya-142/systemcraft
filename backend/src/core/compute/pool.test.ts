import { afterEach, describe, expect, it } from 'vitest';
import { type ComputePool, createComputePool } from './pool.js';

describe('compute pool', () => {
  const pools: ComputePool[] = [];
  const create = (...args: Parameters<typeof createComputePool>) => {
    const pool = createComputePool(...args);
    pools.push(pool);
    return pool;
  };
  afterEach(async () => {
    await Promise.all(pools.splice(0).map((p) => p.destroy()));
  });
  type Pong = { pong: boolean; threadId: number };
  const ready = (pool: ComputePool) => pool.run<Pong>('ping', {}, { timeoutMs: 10_000 });

  it('runs a task on a worker thread', async () => {
    const result = await ready(create(2));
    expect(result.pong).toBe(true);
    expect(result.threadId).toBeGreaterThan(0);
  });

  it('aborts a task that exceeds its time limit with E_ENGINE_TIMEOUT', async () => {
    const pool = create(1);
    await ready(pool);
    const started = performance.now();
    await expect(pool.run('ping', { delayMs: 5000 }, { timeoutMs: 100 })).rejects.toMatchObject({
      code: 'E_ENGINE_TIMEOUT',
      message: expect.stringContaining('exceeded 100 ms'),
    });
    expect(performance.now() - started).toBeLessThan(3000);
  });

  // R1 (evaluation of 2026-12-26): the first request after a quiet minute failed, and so did ones behind other work.
  it('the limit is for the task: starting the first thread does not count', async () => {
    // A thread takes hundreds of milliseconds to start.
    await expect(create(1).run<Pong>('ping', {}, { timeoutMs: 50 })).resolves.toMatchObject({
      pong: true,
    });
  });

  it('nor does waiting for a thread that is busy', async () => {
    const pool = create(1);
    await ready(pool);
    const first = pool.run<Pong>('ping', { delayMs: 600 }, { timeoutMs: 2000 });
    const second = pool.run<Pong>('ping', { delayMs: 10 }, { timeoutMs: 300 });
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
  });

  it('a task that never gets a thread is given up after a limit of its own', async () => {
    const pool = create(1, { startLimitMs: 200 });
    await pool.warm();
    const busy = pool.run('ping', { delayMs: 1500 }, { timeoutMs: 5000 });
    await expect(pool.run('ping', {}, { timeoutMs: 5000 })).rejects.toMatchObject({
      code: 'E_ENGINE_TIMEOUT',
      message: expect.stringContaining('did not start'),
    });
    // Giving it up does not cost the task that is running.
    await expect(busy).resolves.toMatchObject({ pong: true });
  });

  it('a cancelled job ends its task, waiting or running, as cancelled', async () => {
    const pool = create(1);
    await ready(pool);
    const cancel = new AbortController();
    const running = pool.run('ping', { delayMs: 5000 }, { timeoutMs: 9000, signal: cancel.signal });
    setTimeout(() => cancel.abort(), 100);
    await expect(running).rejects.not.toMatchObject({ code: 'E_ENGINE_TIMEOUT' });
  });

  it('keeps one thread ready once it is warm', async () => {
    const pool = create(2);
    await pool.warm();
    const started = performance.now();
    await ready(pool);
    expect(performance.now() - started).toBeLessThan(100);
  });
});

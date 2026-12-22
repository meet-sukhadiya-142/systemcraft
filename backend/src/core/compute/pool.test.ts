import { afterAll, describe, expect, it } from 'vitest';
import { createComputePool } from './pool.js';

describe('compute pool', () => {
  const pool = createComputePool(2);
  afterAll(() => pool.destroy());

  it('runs a task on a worker thread', async () => {
    const result = await pool.run<{ pong: boolean; threadId: number }>(
      'ping',
      {},
      { timeoutMs: 10_000 },
    );
    expect(result.pong).toBe(true);
    expect(result.threadId).toBeGreaterThan(0);
  });

  it('aborts a task that exceeds its time limit with E_ENGINE_TIMEOUT', async () => {
    await expect(pool.run('ping', { delayMs: 5000 }, { timeoutMs: 100 })).rejects.toMatchObject({
      code: 'E_ENGINE_TIMEOUT',
    });
  });
});

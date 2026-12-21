import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { EngineInput } from '@systemcraft/domain';
import { createPiscinaPool } from '../../../src/core/compute/pool.js';

const WORKER = fileURLToPath(new URL('../../fixtures/workers/sleep-worker.mjs', import.meta.url));
const pool = createPiscinaPool({ filename: WORKER, workerData: null, maxThreads: 1 });

function sleep(ms: number, unavailable = false): EngineInput {
  return { sleepMs: ms, unavailable } as unknown as EngineInput;
}

afterAll(async () => {
  await pool.close();
});

// Module 01 §2.4: COMPUTE_THREADS threads, a time limit per task (the thread is replaced after an abort), and the
// engine's "no canonical result" answer turned into 503 E_UNAVAILABLE on the API thread.
describe('compute pool', () => {
  it('returns the worker result with its duration', async () => {
    const evaluation = await pool.evaluate(sleep(0));
    expect(evaluation.result).toEqual({ valid: false, issues: [] });
    expect(evaluation.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('turns a task past its budget into E_ENGINE_TIMEOUT and keeps serving', async () => {
    await expect(pool.evaluate(sleep(5_000), { timeoutMs: 100 })).rejects.toMatchObject({
      code: 'E_ENGINE_TIMEOUT',
    });
    await expect(pool.evaluate(sleep(0))).resolves.toMatchObject({ result: { valid: false } });
  });

  it("turns the engine's 'no canonical result' into 503 E_UNAVAILABLE", async () => {
    await expect(pool.evaluate(sleep(0, true))).rejects.toMatchObject({
      code: 'E_UNAVAILABLE',
      status: 503,
    });
  });

  it('drains on close: a running task finishes before the pool stops (PLT-11)', async () => {
    const drained = createPiscinaPool({ filename: WORKER, workerData: null, maxThreads: 1 });
    const running = drained.evaluate(sleep(300));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await drained.close();
    await expect(running).resolves.toMatchObject({ result: { valid: false } });
  });
});

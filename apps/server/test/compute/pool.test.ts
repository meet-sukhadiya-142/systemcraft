import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { EngineInput } from '@systemcraft/domain';
import { createPiscinaPool } from '../../src/compute/pool.js';

const WORKER = fileURLToPath(new URL('../fixtures/workers/sleep-worker.mjs', import.meta.url));
const pool = createPiscinaPool({ filename: WORKER, workerData: null, maxThreads: 1 });

function sleep(ms: number): EngineInput {
  return { sleepMs: ms } as unknown as EngineInput;
}

afterAll(async () => {
  await pool.close();
});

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
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ValidResult, type EngineInput } from '@systemcraft/domain';
import { ENGINE_VERSION } from '@systemcraft/engine';
import { readManifest, repositoryBundleSource, verifyBundles } from '../../src/config/bundles.js';
import { loadEngine } from '../../src/compute/engine.js';
import { createPiscinaPool, type ComputePool, type WorkerData } from '../../src/compute/pool.js';
import { PATHS } from '../../src/config/paths.js';
import { i1 } from '../support/http.js';

// The real compute path without a database: a pool thread runs src/compute/worker.ts (through tsx), which loads the
// repository bundles, verifies them against the committed manifest and evaluates with E1's engine, as in the server.

/** The first task also waits for the thread to load the TypeScript sources; later ones get the 2 s budget. */
const FIRST_TASK_MS = 60_000;

let pool: ComputePool;
let workerData: WorkerData;

beforeAll(async () => {
  workerData = { manifest: await readManifest(PATHS.manifest) };
  pool = createPiscinaPool({ filename: PATHS.worker, workerData, maxThreads: 1 });
});

afterAll(async () => {
  await pool.close();
});

describe('compute worker (repository bundles, E1 engine)', { timeout: FIRST_TASK_MS }, () => {
  it('C1.5: evaluates I1 with PostgreSQL at rho 0.8 (warning), under the input hash the API thread computes', async () => {
    const input: EngineInput = { doc: i1() };
    const { result } = await pool.evaluate(input, { timeoutMs: FIRST_TASK_MS });

    const valid = ValidResult.parse(result);
    expect(valid.regimes.baseline.nodes['db']).toMatchObject({
      rho: 0.8,
      health: 'warning',
      binding: 'cpu',
    });
    expect(valid.versions.engine).toBe(ENGINE_VERSION);
    const engine = await loadEngine();
    const { bundles } = verifyBundles(await repositoryBundleSource.load(), workerData.manifest);
    expect(valid.inputHash).toBe(engine.canonicalise(input, bundles).inputHash);
  });

  it('turns an engine exception into a rejected task, and the thread keeps serving', async () => {
    const whatIf: EngineInput = {
      doc: i1(),
      scenario: { kind: 'whatif', patch: { op: 'cold_cache', nodeId: 'cache' } },
    };
    await expect(pool.evaluate(whatIf, { timeoutMs: FIRST_TASK_MS })).rejects.toThrow(/E1-D4-06/);
    await expect(pool.evaluate({ doc: i1() })).resolves.toMatchObject({ result: { valid: true } });
  });
});

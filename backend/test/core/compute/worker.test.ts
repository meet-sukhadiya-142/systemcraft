import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ValidResult, type EngineInput } from '@systemcraft/domain';
import { ENGINE_VERSION } from '../../../src/core/compute/engine.js';
import {
  readManifest,
  repositoryBundleSource,
  verifyBundles,
} from '../../../src/core/config/bundles.js';
import { loadEngine } from '../../../src/core/compute/engine.js';
import {
  createPiscinaPool,
  type ComputePool,
  type WorkerData,
} from '../../../src/core/compute/pool.js';
import { PATHS } from '../../../src/core/config/paths.js';
import { i1 } from '../../support/http.js';

// The real compute path without a database: a pool thread runs src/core/compute/worker.ts (through tsx), which loads the
// repository bundles, verifies them against the committed manifest and evaluates with the engine the server loads
// (module 01's stand-in until ENG-03), as in the server.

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

describe(
  'compute worker (repository bundles, the server engine)',
  { timeout: FIRST_TASK_MS },
  () => {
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

    it('reports an input without a canonical result as 503 E_UNAVAILABLE across the thread, and keeps serving', async () => {
      const surge: EngineInput = {
        doc: i1(),
        scenario: { kind: 'surge', multiplier: 3, mode: 'sustained' },
      };
      await expect(pool.evaluate(surge, { timeoutMs: FIRST_TASK_MS })).rejects.toMatchObject({
        code: 'E_UNAVAILABLE',
        status: 503,
      });
      await expect(pool.evaluate({ doc: i1() })).resolves.toMatchObject({
        result: { valid: true },
      });
    });
  },
);

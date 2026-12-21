import { workerData } from 'node:worker_threads';
import type { Bundles, EngineInput, EngineResult, EvaluateFn } from '@systemcraft/domain';
import { repositoryBundleSource, verifyBundles } from '../config/bundles.js';
import { isNoCanonicalResult, loadEngine } from './engine.js';
import type { WorkerData, WorkerOutcome } from './pool.js';

// A compute-pool thread (module 01 §2.4). The bundles are loaded and checked against the manifest once per thread, on
// the first task; tasks receive only their input. Errors lose their class across the thread boundary, so the engine's
// "no canonical result" signal travels as a value.

type Runtime = { evaluate: EvaluateFn; bundles: Bundles };

let runtime: Promise<Runtime> | undefined;

async function start(data: WorkerData): Promise<Runtime> {
  const verified = verifyBundles(await repositoryBundleSource.load(), data.manifest);
  const engine = await loadEngine();
  return { evaluate: engine.evaluate, bundles: verified.bundles };
}

export async function evaluate(task: { input: EngineInput }): Promise<WorkerOutcome> {
  runtime ??= start(workerData as WorkerData);
  const { evaluate: run, bundles } = await runtime;
  try {
    const result: EngineResult = run(task.input, bundles);
    return { kind: 'result', result };
  } catch (error) {
    if (isNoCanonicalResult(error)) {
      return { kind: 'unavailable', message: (error as Error).message };
    }
    throw error;
  }
}

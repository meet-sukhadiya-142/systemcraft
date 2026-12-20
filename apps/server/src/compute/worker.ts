import { workerData } from 'node:worker_threads';
import type { Bundles, EngineInput, EngineResult, EvaluateFn } from '@systemcraft/domain';
import { repositoryBundleSource, verifyBundles } from '../config/bundles.js';
import { loadEngine } from './engine.js';
import type { WorkerData } from './pool.js';

// A compute-pool thread (DEV-4 §3.4). The bundles are loaded and checked against the manifest once per thread, on the
// first task; tasks receive only their input.

type Runtime = { evaluate: EvaluateFn; bundles: Bundles };

let runtime: Promise<Runtime> | undefined;

async function start(data: WorkerData): Promise<Runtime> {
  const verified = verifyBundles(await repositoryBundleSource.load(), data.manifest);
  const engine = await loadEngine();
  return { evaluate: engine.evaluate, bundles: verified.bundles };
}

export async function evaluate(task: { input: EngineInput }): Promise<EngineResult> {
  runtime ??= start(workerData as WorkerData);
  const { evaluate: run, bundles } = await runtime;
  return run(task.input, bundles);
}

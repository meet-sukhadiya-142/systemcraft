import { performance } from 'node:perf_hooks';
import type { Bundles, EngineResult } from '@systemcraft/domain';
import { evaluate as evaluateEngine } from '@systemcraft/engine';
import { loadCatalog } from '../../config/bundles.js';

// Module 03: one canonical evaluation on a worker thread. The bundles load once per thread from the same
// committed data the main thread verified against bundles.manifest.json at startup.

let bundles: Bundles | undefined;

export interface EvaluateOutput {
  result: EngineResult;
  durationMs: number;
}

export function evaluate(input: unknown): EvaluateOutput {
  bundles ??= loadCatalog().bundles;
  const started = performance.now();
  const result = evaluateEngine(input, bundles);
  return { result, durationMs: performance.now() - started };
}

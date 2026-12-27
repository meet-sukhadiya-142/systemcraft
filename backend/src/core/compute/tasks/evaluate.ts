import { performance } from 'node:perf_hooks';
import type { EngineResult } from '@systemcraft/domain';
import { evaluate as evaluateEngine } from '@systemcraft/engine';
import { threadBundles } from './bundles.js';

// Module 03: one canonical evaluation on a worker thread.

export interface EvaluateOutput {
  result: EngineResult;
  durationMs: number;
}

export function evaluate(input: unknown): EvaluateOutput {
  const bundles = threadBundles();
  const started = performance.now();
  const result = evaluateEngine(input, bundles);
  return { result, durationMs: performance.now() - started };
}

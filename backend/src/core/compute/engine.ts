import type { CanonicaliseFn, EvaluateFn, ExplainFn, ValidateFn } from '@systemcraft/domain';
import * as standIn from './fixture-engine.js';

// The engine seam (CONTRACTS §8): the API thread uses validate, canonicalise and explain directly; evaluate runs only
// inside the compute pool's worker threads (module 01 §2.4). Until module 03 delivers `@systemcraft/engine`, the
// labelled stand-in in fixture-engine.ts answers (module 01 §1.7); ENG-03 switches this import, nothing else.

export type EngineModule = {
  version: string;
  validate: ValidateFn;
  canonicalise: CanonicaliseFn;
  evaluate: EvaluateFn;
  explain: ExplainFn;
};

/**
 * What request handlers may call; evaluation goes through ComputePool. Not CONTRACTS §8's `EnginePort`, the
 * asynchronous pipeline port that module 08's `jobs/deps.ts` builds per job.
 */
export type EngineApi = Omit<EngineModule, 'evaluate'>;

/** The engine version the bundle manifest pins. */
export const ENGINE_VERSION = standIn.FIXTURE_ENGINE_VERSION;

export function loadEngine(): Promise<EngineModule> {
  return Promise.resolve({
    version: ENGINE_VERSION,
    validate: standIn.validate,
    canonicalise: standIn.canonicalise,
    evaluate: standIn.evaluate,
    explain: standIn.explain,
  });
}

/** True for the stand-in's "no canonical result" signal, which the worker reports across the thread boundary. */
export function isNoCanonicalResult(error: unknown): boolean {
  return error instanceof standIn.NoFixtureResult;
}

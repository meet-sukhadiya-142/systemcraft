import type { CanonicaliseFn, EvaluateFn, ExplainFn, ValidateFn } from '@systemcraft/domain';
import { ENGINE_VERSION, canonicalise, evaluate, explain, validate } from '@systemcraft/engine';

// The engine's pure functions (CONTRACTS §8, E1). The API thread uses validate, canonicalise and explain directly;
// evaluate runs only inside the compute pool's worker threads (DEV-4 §3.4).

export type EngineModule = {
  version: string;
  validate: ValidateFn;
  canonicalise: CanonicaliseFn;
  evaluate: EvaluateFn;
  explain: ExplainFn;
};

/**
 * What request handlers may call; evaluation goes through ComputePool. Not CONTRACTS §8's `EnginePort`, the
 * asynchronous pipeline port that `jobs/deps.ts` builds per job.
 */
export type EngineApi = Omit<EngineModule, 'evaluate'>;

/**
 * The repository engine, `@systemcraft/engine` (E1), bundled with the server like the catalog data. The API thread
 * (main.ts) and every compute worker load it through here, so both run the same version the manifest pins.
 */
export function loadEngine(): Promise<EngineModule> {
  return Promise.resolve({ version: ENGINE_VERSION, validate, canonicalise, evaluate, explain });
}

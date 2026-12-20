import {
  AppError,
  type CanonicaliseFn,
  type EvaluateFn,
  type ExplainFn,
  type ValidateFn,
} from '@systemcraft/domain';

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
 * The repository engine. `@systemcraft/engine` exports these functions from E1-D1-03; the server is wired to it when it
 * lands (owner E4). Until then startup stops here, after bundle verification, rather than serving a stand-in.
 */
export function loadEngine(): Promise<EngineModule> {
  return Promise.reject(
    new AppError(
      'E_UNAVAILABLE',
      'The engine is not wired yet: it arrives with E1-D1-03 (@systemcraft/engine)',
    ),
  );
}

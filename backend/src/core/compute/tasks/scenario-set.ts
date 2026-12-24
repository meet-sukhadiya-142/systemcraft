import type {
  Bundles,
  PolicyContext,
  ScenarioBasis,
  ScenarioComputation,
  SurgeSpec,
} from '@systemcraft/domain';
import { surge } from '@systemcraft/scenarios';
import { loadCatalog } from '../../config/bundles.js';

// Module 12: one complete scenario (every option, its sizing and the comparison) on a worker thread.

export interface ScenarioCall {
  kind: 'surge';
  basis: ScenarioBasis;
  spec: SurgeSpec;
  policy: PolicyContext;
}

let loaded: Bundles | undefined;

export const computeScenario = (call: ScenarioCall, bundles: Bundles): ScenarioComputation =>
  surge(call.basis, call.spec, bundles, call.policy);

export function scenarioSet(call: ScenarioCall): {
  computation: ScenarioComputation;
  durationMs: number;
} {
  loaded ??= loadCatalog().bundles;
  const started = performance.now();
  const computation = computeScenario(call, loaded);
  return { computation, durationMs: performance.now() - started };
}

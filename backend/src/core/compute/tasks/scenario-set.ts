import type {
  Bundles,
  OptionInput,
  PolicyContext,
  ScenarioBasis,
  ScenarioComputation,
  SurgeSpec,
  SwapTarget,
} from '@systemcraft/domain';
import { compare, scaling, surge, swap } from '@systemcraft/scenarios';
import { loadCatalog } from '../../config/bundles.js';

// Module 12: one complete scenario (every option, its sizing and the comparison) on a worker thread.

export type ScenarioCall = { basis: ScenarioBasis; policy: PolicyContext } & (
  | { kind: 'surge'; spec: SurgeSpec }
  | { kind: 'scaling'; nodeId: string }
  | { kind: 'swap'; target: SwapTarget }
  | { kind: 'compare'; options: OptionInput[] }
);

let loaded: Bundles | undefined;

/** Null when the node to scale has no size or count that may change. */
export function computeScenario(call: ScenarioCall, bundles: Bundles): ScenarioComputation | null {
  const { basis, policy } = call;
  switch (call.kind) {
    case 'surge':
      return surge(basis, call.spec, bundles, policy);
    case 'scaling':
      return scaling(basis, call.nodeId, bundles, policy);
    case 'swap':
      return swap(basis, call.target, bundles, policy);
    case 'compare':
      return compare(basis, call.options, bundles, policy);
  }
}

export function scenarioSet(call: ScenarioCall): {
  computation: ScenarioComputation | null;
  durationMs: number;
} {
  loaded ??= loadCatalog().bundles;
  const started = performance.now();
  const computation = computeScenario(call, loaded);
  return { computation, durationMs: performance.now() - started };
}

import type {
  AssessedVerdict,
  Constraints,
  CostResult,
  MeasuredCheck,
  OperationalCheck,
  PricedCost,
  Regime,
  RegimeResult,
  UnavailableCost,
  UnpricedVerdict,
} from '@systemcraft/domain';
import type { Dimension, NodeCapacity } from '../capacity/capacity.js';
import { compareRatios, ratioValue } from '../capacity/health.js';

// A§8.10 verdict with Kleene logic: any FAIL → INFEASIBLE; else any UNAVAILABLE → UNAVAILABLE; only all PASS →
// FEASIBLE. Day 1 checks: throughput (every limited dimension ≤ 0.95, or < 0.70 in Healthy-only mode) and the slowest
// active sync path per regime, plus the budget, which stays UNAVAILABLE while cost is (a missing price is not a
// failed budget).

/** The pairs ValidResult allows: a priced cost with an assessed verdict, or an unavailable cost with an unpriced one. */
export type CostAndVerdict =
  | { cost: PricedCost; verdict: AssessedVerdict }
  | { cost: UnavailableCost; verdict: UnpricedVerdict };

type RegimeState = { regime: Regime; result: RegimeResult; capacity: Map<string, NodeCapacity> };

function throughputCheck(state: RegimeState, constraints: Constraints): OperationalCheck | null {
  const healthyOnly = constraints.feasibilityMode === 'healthy_only';
  const threshold = healthyOnly ? 0.7 : 0.95;
  let worst: { nodeId: string; capacity: NodeCapacity; binding: Dimension } | undefined;
  for (const [nodeId, capacity] of state.capacity) {
    const { binding } = capacity;
    if (binding === undefined) {
      continue;
    }
    if (worst === undefined || compareRatios(binding.ratio, worst.binding.ratio) > 0) {
      worst = { nodeId, capacity, binding };
    }
  }
  if (worst === undefined) {
    return null;
  }
  const { health } = worst.capacity;
  const failed = health === 'critical' || (healthyOnly && health === 'warning');
  const actual = ratioValue(worst.binding.ratio);
  return {
    check: 'throughput',
    regime: state.regime,
    status: failed ? 'FAIL' : 'PASS',
    actual,
    target: threshold,
    unit: 'ratio',
    margin: actual === 'unbounded' ? null : threshold - actual,
    evidencePointer: `/regimes/${state.regime}/nodes/${worst.nodeId}/rho`,
    limiting: { nodeId: worst.nodeId, metric: worst.binding.name, threshold },
  };
}

function latencyCheck(state: RegimeState, constraints: Constraints): OperationalCheck | null {
  const { latency } = state.result;
  if (latency.criticalPathId === null) {
    return null; // a purely idle graph has no request latency to test (A§8.8)
  }
  const actual = latency.e2eMs;
  const passed = actual !== 'unstable' && actual <= constraints.maxLatencyMs;
  return {
    check: 'latency',
    regime: state.regime,
    status: passed ? 'PASS' : 'FAIL',
    actual,
    target: constraints.maxLatencyMs,
    unit: 'ms',
    margin: actual === 'unstable' ? null : constraints.maxLatencyMs - actual,
    evidencePointer: `/regimes/${state.regime}/latency/e2eMs`,
  };
}

export function verdictOf(
  states: readonly RegimeState[],
  constraints: Constraints,
  cost: CostResult,
): CostAndVerdict {
  const operational: OperationalCheck[] = [];
  for (const state of states) {
    const throughput = throughputCheck(state, constraints);
    if (throughput !== null) {
      operational.push(throughput);
    }
    const latency = latencyCheck(state, constraints);
    if (latency !== null) {
      operational.push(latency);
    }
  }
  const anyFail = operational.some((check) => check.status === 'FAIL');
  const target = Math.round(constraints.monthlyBudgetUsd * 1_000_000);
  if (cost.status === 'UNAVAILABLE') {
    return {
      cost,
      verdict: {
        overall: anyFail ? 'INFEASIBLE' : 'UNAVAILABLE',
        reason: cost.reason,
        checks: [
          ...operational,
          { check: 'budget', status: 'UNAVAILABLE', reason: cost.reason, target, unit: 'microUSD' },
        ],
      },
    };
  }
  const budget: MeasuredCheck = {
    check: 'budget',
    status: cost.totalMicroUsd <= target ? 'PASS' : 'FAIL',
    actual: cost.totalMicroUsd,
    target,
    unit: 'microUSD',
    margin: target - cost.totalMicroUsd,
    evidencePointer: '/cost/totalMicroUsd',
  };
  const checks: MeasuredCheck[] = [...operational, budget];
  return {
    cost,
    verdict: {
      overall: checks.some((check) => check.status === 'FAIL') ? 'INFEASIBLE' : 'FEASIBLE',
      checks,
    },
  };
}

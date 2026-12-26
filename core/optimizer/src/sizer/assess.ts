import type {
  Bundles,
  EngineInput,
  FailedCheck,
  MeasuredCheck,
  SizingTarget,
  ValidResult,
} from '@systemcraft/domain';
import { canonicalise, evaluate, inputHashOf } from '@systemcraft/engine';

// One evaluated configuration and the orders that compare configurations (A§9.7, A§9.8 step 5).

export interface Assessed {
  input: EngineInput;
  result: ValidResult;
  failed: FailedCheck[];
  costMicroUsd: number | null;
  /** Worst path over the target regimes; Infinity when unstable. */
  latencyMs: number;
  /** Highest utilisation over the target regimes. */
  rho: number;
}

export const inputHash = (input: EngineInput, bundles: Bundles): string =>
  inputHashOf(canonicalise(input.doc, input.scenario, bundles), bundles);

export const numeric = (value: number | string): number =>
  typeof value === 'number' ? value : Number.POSITIVE_INFINITY;

export const counts = (target: SizingTarget, regime: string): boolean =>
  target.regimes.length === 0 || (target.regimes as string[]).includes(regime);

/** The checks a sizing target counts: its regimes, its headroom mode and, when enforced, the budget. */
function failures(result: ValidResult, target: SizingTarget): FailedCheck[] {
  const sameMode = result.inputs.constraints.feasibilityMode === target.feasibilityMode;
  const strict = target.feasibilityMode === 'healthy_only';
  const failed: FailedCheck[] = [];
  for (const check of result.verdict.checks) {
    if (check.status === 'UNAVAILABLE') continue;
    if (check.check === 'budget' && !target.enforceBudget) continue;
    if (check.regime !== undefined && !counts(target, check.regime)) continue;
    let fails = check.status === 'FAIL';
    let limit = check.target;
    if (check.check === 'throughput' && !sameMode) {
      const actual = numeric(check.actual);
      fails = strict ? actual >= 0.7 : actual > 0.95;
      limit = strict ? 0.7 : 0.95;
    }
    if (fails) failed.push({ ...(check as MeasuredCheck), target: limit, status: 'FAIL' });
  }
  return failed;
}

/** Null when the engine rejects the configuration. */
export function assess(
  input: EngineInput,
  target: SizingTarget,
  bundles: Bundles,
): Assessed | null {
  const result = evaluate(input, bundles);
  if (!result.valid) return null;
  let latencyMs = 0;
  let rho = 0;
  for (const check of result.verdict.checks) {
    if (check.status === 'UNAVAILABLE' || check.regime === undefined) continue;
    if (!counts(target, check.regime)) continue;
    if (check.check === 'latency') latencyMs = Math.max(latencyMs, numeric(check.actual));
    if (check.check === 'throughput') rho = Math.max(rho, numeric(check.actual));
  }
  return {
    input,
    result,
    failed: failures(result, target),
    costMicroUsd: result.cost.status === 'AVAILABLE' ? result.cost.totalMicroUsd : null,
    latencyMs,
    rho,
  };
}

const order = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0);
const price = (a: Assessed): number => a.costMicroUsd ?? Number.POSITIVE_INFINITY;

/** A§9.7: cost, then latency margin, then headroom. Callers break the remaining tie by position. */
export const byRank = (a: Assessed, b: Assessed): number =>
  order(price(a), price(b)) || order(a.latencyMs, b.latencyMs) || order(a.rho, b.rho);

const violation = (failed: readonly FailedCheck[]): number =>
  failed.reduce((worst, c) => Math.max(worst, (numeric(c.actual) - c.target) / c.target), 0);
const measured = (a: Assessed): FailedCheck[] =>
  a.failed.filter((c) => Number.isFinite(numeric(c.actual)));

/**
 * CONTRACTS §3.5 `asBuilt`: fewest failed checks, then the smallest normalised violation, then cost. An unstable latency
 * has no size, so between two unstable designs the violations that do have one decide.
 */
export const byCloseness = (a: Assessed, b: Assessed): number =>
  order(a.failed.length, b.failed.length) ||
  order(violation(a.failed), violation(b.failed)) ||
  order(violation(measured(a)), violation(measured(b))) ||
  byRank(a, b);
